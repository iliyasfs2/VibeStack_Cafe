from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import AuthenticatedUser, get_current_user, require_roles
from app.core.enums import UserRole
from app.core.exceptions import UnauthorizedError
from app.core.rate_limit import RateLimiter
from app.core.redis import get_redis
from app.core.security import (
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    clear_auth_cookies,
    set_auth_cookies,
)
from app.modules.auth.repository import UserRepository
from app.modules.auth.schemas import (
    AdminUserUpdateRequest,
    AuthResponse,
    ChangePasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    UserListResponse,
    UserOut,
    UserUpdateRequest,
)
from app.modules.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["Auth"])
admin_router = APIRouter(prefix="/admin/users", tags=["Admin - Users"])

auth_rate_limiter = RateLimiter(max_requests=10, window_seconds=60, key_prefix="rl_auth")


def get_auth_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthService:
    return AuthService(repo=UserRepository(db), redis=redis, settings=settings)


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(auth_rate_limiter)],
)
async def register(
    data: RegisterRequest,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthResponse:
    user, access_token, refresh_token = await service.register(data)
    set_auth_cookies(response, access_token, refresh_token, settings)
    return AuthResponse(user=UserOut.model_validate(user), access_token=access_token)


@router.post(
    "/login",
    response_model=AuthResponse,
    dependencies=[Depends(auth_rate_limiter)],
)
async def login(
    data: LoginRequest,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthResponse:
    user, access_token, refresh_token = await service.login(data)
    set_auth_cookies(response, access_token, refresh_token, settings)
    return AuthResponse(user=UserOut.model_validate(user), access_token=access_token)


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    body: RefreshRequest | None = None,
) -> AuthResponse:
    token = (body.refresh_token if body and body.refresh_token else None) or request.cookies.get(
        REFRESH_COOKIE_NAME
    )
    if not token:
        raise UnauthorizedError("Missing refresh token")

    user, access_token, new_refresh_token = await service.refresh_tokens(token)
    set_auth_cookies(response, access_token, new_refresh_token, settings)
    return AuthResponse(user=UserOut.model_validate(user), access_token=access_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    auth_header = request.headers.get("Authorization")
    bearer_token = (
        auth_header.removeprefix("Bearer ").strip()
        if auth_header and auth_header.startswith("Bearer ")
        else None
    )
    access_token = bearer_token or request.cookies.get(ACCESS_COOKIE_NAME)
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)

    await service.logout(access_token=access_token, refresh_token=refresh_token)
    clear_auth_cookies(response, settings)


@router.get("/me", response_model=UserOut)
async def get_me(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserOut:
    user = await service.get_profile(current_user.id)
    return UserOut.model_validate(user)


@router.patch("/me", response_model=UserOut)
async def update_me(
    data: UserUpdateRequest,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserOut:
    user = await service.update_profile(current_user.id, data)
    return UserOut.model_validate(user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    data: ChangePasswordRequest,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> None:
    await service.change_password(current_user.id, data)


@admin_router.get("", response_model=UserListResponse)
async def list_users(
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[AuthService, Depends(get_auth_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    role: UserRole | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> UserListResponse:
    users, total = await service.list_users(limit=limit, offset=offset, role=role, search=search)
    return UserListResponse(
        items=[UserOut.model_validate(u) for u in users],
        total=total,
        limit=limit,
        offset=offset,
    )


@admin_router.patch("/{user_id}", response_model=UserOut)
async def admin_update_user(
    user_id: UUID,
    data: AdminUserUpdateRequest,
    admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserOut:
    user = await service.admin_update_user(admin.id, user_id, data)
    return UserOut.model_validate(user)
