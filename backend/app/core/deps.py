from collections.abc import Callable, Coroutine
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, Request
from pydantic import BaseModel
from redis.asyncio import Redis

from app.core.config import Settings, get_settings
from app.core.enums import TokenType, UserRole
from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.redis import get_redis
from app.core.security import ACCESS_COOKIE_NAME, decode_token

BLACKLIST_KEY_PREFIX = "token_blacklist"


class AuthenticatedUser(BaseModel):
    id: UUID
    role: UserRole
    jti: str


async def blacklist_token(redis: Redis, jti: str, ttl_seconds: int) -> None:
    if ttl_seconds > 0:
        await redis.set(f"{BLACKLIST_KEY_PREFIX}:{jti}", "1", ex=ttl_seconds)


async def is_token_blacklisted(redis: Redis, jti: str) -> bool:
    exists: int = await redis.exists(f"{BLACKLIST_KEY_PREFIX}:{jti}")
    return exists > 0


def _extract_bearer_or_cookie_token(request: Request) -> str:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.removeprefix("Bearer ").strip()
        if token:
            return token

    cookie_token = request.cookies.get(ACCESS_COOKIE_NAME)
    if cookie_token:
        return cookie_token

    raise UnauthorizedError("Missing authentication token")


async def get_current_user(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> AuthenticatedUser:
    token = _extract_bearer_or_cookie_token(request)
    payload = decode_token(token, expected_type=TokenType.ACCESS, settings=settings)

    if await is_token_blacklisted(redis, payload.jti):
        raise UnauthorizedError("Token has been revoked")

    try:
        user_id = UUID(payload.sub)
    except ValueError as exc:
        raise UnauthorizedError("Invalid token subject") from exc

    return AuthenticatedUser(id=user_id, role=payload.role, jti=payload.jti)


def require_roles(
    *allowed_roles: UserRole,
) -> Callable[[AuthenticatedUser], Coroutine[Any, Any, AuthenticatedUser]]:
    async def role_checker(
        current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ) -> AuthenticatedUser:
        if current_user.role not in allowed_roles:
            raise ForbiddenError("Insufficient permissions")
        return current_user

    return role_checker
