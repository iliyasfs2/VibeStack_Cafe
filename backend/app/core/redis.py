from typing import cast

from fakeredis.aioredis import FakeRedis
from fastapi import Request
from redis.asyncio import Redis, from_url

from app.core.config import Environment, Settings


def create_redis_client(settings: Settings) -> Redis:
    if settings.REDIS_URL.startswith("memory://"):
        if settings.ENVIRONMENT == Environment.PRODUCTION:
            raise ValueError(
                "In-memory Redis fallback (memory://) is forbidden in production environment"
            )
        return cast(Redis, FakeRedis(decode_responses=True))

    return from_url(
        settings.REDIS_URL,
        encoding="utf-8",
        decode_responses=True,
        socket_connect_timeout=0.3,
        socket_timeout=0.4,
    )


async def close_redis_client(redis: Redis) -> None:
    await redis.aclose()


async def get_redis(request: Request) -> Redis:
    redis: Redis = request.app.state.redis
    return redis
