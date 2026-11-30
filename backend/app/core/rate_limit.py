import asyncio
import time
from typing import Annotated, Any

import httpx
from fastapi import Depends, Request
from redis.asyncio import Redis

from app.core.config import Environment, Settings, get_settings
from app.core.exceptions import RateLimitError
from app.core.redis import get_redis

_LOCAL_COUNTS: dict[str, tuple[int, float]] = {}
_LOCAL_BLOCKS: dict[str, float] = {}


def _extract_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "unknown"


async def _send_security_event_to_cockpit(
    ingest_url: str,
    ingest_key: str,
    payload: dict[str, Any],
) -> None:
    target = f"{ingest_url.rstrip('/')}/api/v1/ingest/security"
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            await client.post(
                target,
                headers={"X-Ingest-Key": ingest_key},
                json=payload,
            )
    except Exception:
        return


def _schedule_security_report(
    settings: Settings,
    client_ip: str,
    path: str,
    key_prefix: str,
) -> None:
    if not settings.COCKPIT_INGEST_URL or not settings.COCKPIT_INGEST_KEY:
        return
    if settings.ENVIRONMENT == Environment.TEST:
        return
    event_type = "brute_force" if "auth" in key_prefix or "/auth/" in path else "rate_limit"
    payload = {
        "event_type": event_type,
        "ip_address": client_ip[:64],
        "path": path[:255] or "/",
        "blocked": True,
    }
    try:
        asyncio.create_task(
            _send_security_event_to_cockpit(
                settings.COCKPIT_INGEST_URL,
                settings.COCKPIT_INGEST_KEY,
                payload,
            )
        )
    except RuntimeError:
        return


class RateLimiter:
    def __init__(
        self,
        max_requests: int,
        window_seconds: int,
        key_prefix: str = "rl",
        block_seconds: int = 900,
    ) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.key_prefix = key_prefix
        self.block_seconds = block_seconds

    async def __call__(
        self,
        request: Request,
        redis: Annotated[Redis, Depends(get_redis)],
        settings: Annotated[Settings, Depends(get_settings)],
    ) -> None:
        client_ip = _extract_client_ip(request)
        block_key = f"{self.key_prefix}:blocked:{client_ip}"
        count_key = f"{self.key_prefix}:{request.url.path}:{client_ip}"

        try:
            is_blocked = await redis.get(block_key)
            if is_blocked:
                _schedule_security_report(settings, client_ip, request.url.path, self.key_prefix)
                raise RateLimitError("IP temporarily blocked due to suspicious activity")

            current_count = await redis.incr(count_key)
            if current_count == 1:
                await redis.expire(count_key, self.window_seconds)

            if current_count > self.max_requests:
                await redis.set(block_key, "1", ex=self.block_seconds)
                _schedule_security_report(settings, client_ip, request.url.path, self.key_prefix)
                raise RateLimitError("IP temporarily blocked due to suspicious activity")
        except RateLimitError:
            raise
        except Exception:
            now = time.monotonic()
            blocked_until = _LOCAL_BLOCKS.get(block_key, 0.0)
            if blocked_until > now:
                _schedule_security_report(settings, client_ip, request.url.path, self.key_prefix)
                raise RateLimitError("IP temporarily blocked due to suspicious activity") from None

            count, reset_at = _LOCAL_COUNTS.get(count_key, (0, now + self.window_seconds))
            if now > reset_at:
                count = 0
                reset_at = now + self.window_seconds
            count += 1
            _LOCAL_COUNTS[count_key] = (count, reset_at)
            if count > self.max_requests:
                _LOCAL_BLOCKS[block_key] = now + self.block_seconds
                _schedule_security_report(settings, client_ip, request.url.path, self.key_prefix)
                raise RateLimitError("IP temporarily blocked due to suspicious activity") from None
