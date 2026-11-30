from datetime import UTC, datetime
from uuid import UUID

from redis.asyncio import Redis

from app.core.config import Settings
from app.core.deps import blacklist_token, is_token_blacklisted
from app.core.enums import TokenType, UserRole
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
)
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.modules.auth.models import User
from app.modules.auth.repository import UserRepository
from app.modules.auth.schemas import (
    AdminUserUpdateRequest,
    ChangePasswordRequest,
    LoginRequest,
    RegisterRequest,
    UserUpdateRequest,
)


class AuthService:
    def __init__(self, repo: UserRepository, redis: Redis, settings: Settings) -> None:
        self.repo = repo
        self.redis = redis
        self.settings = settings

    def _issue_tokens(self, user: User) -> tuple[str, str]:
        access = create_access_token(str(user.id), user.role, self.settings)
        refresh = create_refresh_token(str(user.id), user.role, self.settings)
        return access, refresh

    @staticmethod
    def _remaining_ttl(exp: int) -> int:
        now_ts = int(datetime.now(UTC).timestamp())
        return max(0, exp - now_ts)

    async def register(self, data: RegisterRequest) -> tuple[User, str, str]:
        if data.email and await self.repo.get_by_email(data.email):
            raise ConflictError("Email is already registered")
        if data.phone and await self.repo.get_by_phone(data.phone):
            raise ConflictError("Phone is already registered")

        hashed = hash_password(data.password)
        user = await self.repo.create(
            full_name=data.full_name,
            email=data.email,
            phone=data.phone,
            hashed_password=hashed,
            role=UserRole.CUSTOMER,
        )
        access, refresh = self._issue_tokens(user)
        return user, access, refresh

    async def login(self, data: LoginRequest) -> tuple[User, str, str]:
        user = await self.repo.get_by_identifier(data.identifier)
        if not user or not verify_password(data.password, user.hashed_password):
            raise UnauthorizedError("Invalid credentials")
        if not user.is_active:
            raise ForbiddenError("Account is inactive")

        access, refresh = self._issue_tokens(user)
        return user, access, refresh

    async def refresh_tokens(self, refresh_token: str) -> tuple[User, str, str]:
        payload = decode_token(
            refresh_token,
            expected_type=TokenType.REFRESH,
            settings=self.settings,
        )
        if await is_token_blacklisted(self.redis, payload.jti):
            raise UnauthorizedError("Refresh token has been revoked")

        try:
            user_id = UUID(payload.sub)
        except ValueError as exc:
            raise UnauthorizedError("Invalid token subject") from exc

        user = await self.repo.get_by_id(user_id)
        if not user:
            raise UnauthorizedError("User not found")
        if not user.is_active:
            raise ForbiddenError("Account is inactive")

        ttl = self._remaining_ttl(payload.exp)
        await blacklist_token(self.redis, payload.jti, ttl)

        access, refresh = self._issue_tokens(user)
        return user, access, refresh

    async def logout(
        self,
        access_token: str | None,
        refresh_token: str | None,
    ) -> None:
        if access_token:
            try:
                access_payload = decode_token(access_token, TokenType.ACCESS, self.settings)
                await blacklist_token(
                    self.redis,
                    access_payload.jti,
                    self._remaining_ttl(access_payload.exp),
                )
            except UnauthorizedError:
                pass

        if refresh_token:
            try:
                refresh_payload = decode_token(refresh_token, TokenType.REFRESH, self.settings)
                await blacklist_token(
                    self.redis,
                    refresh_payload.jti,
                    self._remaining_ttl(refresh_payload.exp),
                )
            except UnauthorizedError:
                pass

    async def get_profile(self, user_id: UUID) -> User:
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise NotFoundError("User not found")
        if not user.is_active:
            raise ForbiddenError("Account is inactive")
        return user

    async def update_profile(self, user_id: UUID, data: UserUpdateRequest) -> User:
        user = await self.get_profile(user_id)
        user.full_name = data.full_name
        return await self.repo.save(user)

    async def change_password(self, user_id: UUID, data: ChangePasswordRequest) -> None:
        user = await self.get_profile(user_id)
        if not verify_password(data.current_password, user.hashed_password):
            raise BadRequestError("Current password is incorrect")
        user.hashed_password = hash_password(data.new_password)
        await self.repo.save(user)

    async def list_users(
        self,
        limit: int,
        offset: int,
        role: UserRole | None = None,
        search: str | None = None,
    ) -> tuple[list[User], int]:
        return await self.repo.list_users(limit=limit, offset=offset, role=role, search=search)

    async def admin_update_user(
        self,
        admin_id: UUID,
        target_user_id: UUID,
        data: AdminUserUpdateRequest,
    ) -> User:
        user = await self.repo.get_by_id(target_user_id)
        if not user:
            raise NotFoundError("User not found")

        if target_user_id == admin_id:
            if data.is_active is False:
                raise BadRequestError("Cannot deactivate your own account")
            if data.role is not None and data.role != user.role:
                raise BadRequestError("Cannot change your own role")

        if data.role is not None:
            user.role = data.role
        if data.is_active is not None:
            user.is_active = data.is_active

        return await self.repo.save(user)
