import time
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from redis.asyncio import Redis

from app.core.redis import get_redis

ACTIVE_SESSIONS_KEY = "presence:active_sessions"
PEAK_SESSIONS_KEY = "presence:peak_sessions"
PRESENCE_WINDOW_SECONDS = 60

_LOCAL_SESSIONS: dict[str, float] = {}
_LOCAL_PEAK = 0

router = APIRouter(prefix="/presence", tags=["Presence"])


class PresencePingRequest(BaseModel):
    session_id: str = Field(min_length=4, max_length=120)


class PresenceStatsOut(BaseModel):
    active_users: int
    peak_users: int


def _prune_local_sessions(now: float) -> int:
    cutoff = now - PRESENCE_WINDOW_SECONDS
    expired = [sid for sid, ts in _LOCAL_SESSIONS.items() if ts < cutoff]
    for sid in expired:
        _LOCAL_SESSIONS.pop(sid, None)
    return len(_LOCAL_SESSIONS)


async def record_presence_ping(redis: Redis, session_id: str) -> PresenceStatsOut:
    global _LOCAL_PEAK
    now = time.time()
    cutoff = now - PRESENCE_WINDOW_SECONDS

    try:
        await redis.zadd(ACTIVE_SESSIONS_KEY, {session_id: now})
        await redis.zremrangebyscore(ACTIVE_SESSIONS_KEY, "-inf", cutoff)
        active_count = int(await redis.zcard(ACTIVE_SESSIONS_KEY))

        raw_peak = await redis.get(PEAK_SESSIONS_KEY)
        current_peak = int(raw_peak) if raw_peak is not None else 0
        if active_count > current_peak:
            await redis.set(PEAK_SESSIONS_KEY, str(active_count))
            current_peak = active_count

        return PresenceStatsOut(active_users=active_count, peak_users=current_peak)
    except Exception:
        _LOCAL_SESSIONS[session_id] = now
        active_count = _prune_local_sessions(now)
        if active_count > _LOCAL_PEAK:
            _LOCAL_PEAK = active_count
        return PresenceStatsOut(active_users=active_count, peak_users=_LOCAL_PEAK)


async def get_presence_stats(redis: Redis) -> PresenceStatsOut:
    cutoff = time.time() - PRESENCE_WINDOW_SECONDS
    try:
        await redis.zremrangebyscore(ACTIVE_SESSIONS_KEY, "-inf", cutoff)
        active_count = int(await redis.zcard(ACTIVE_SESSIONS_KEY))
        raw_peak = await redis.get(PEAK_SESSIONS_KEY)
        peak_count = int(raw_peak) if raw_peak is not None else active_count
        return PresenceStatsOut(active_users=active_count, peak_users=max(peak_count, active_count))
    except Exception:
        active_count = _prune_local_sessions(time.time())
        return PresenceStatsOut(
            active_users=active_count,
            peak_users=max(_LOCAL_PEAK, active_count),
        )


@router.post("/ping", response_model=PresenceStatsOut, status_code=status.HTTP_200_OK)
async def ping_presence(
    data: PresencePingRequest,
    redis: Annotated[Redis, Depends(get_redis)],
) -> PresenceStatsOut:
    return await record_presence_ping(redis, data.session_id)
