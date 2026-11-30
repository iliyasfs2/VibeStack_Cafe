import uuid
from typing import Annotated

from fakeredis.aioredis import FakeRedis
from fastapi import Depends, FastAPI
from httpx import AsyncClient

from app.core.config import Settings
from app.core.deps import AuthenticatedUser, blacklist_token, get_current_user, require_roles
from app.core.enums import TokenType, UserRole
from app.core.security import ACCESS_COOKIE_NAME, create_access_token, decode_token


def _register_protected_routes(app: FastAPI) -> None:
    @app.get("/_test/me")
    async def me(
        user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ) -> dict[str, str]:
        return {"id": str(user.id), "role": user.role.value}

    @app.get("/_test/admin")
    async def admin_only(
        user: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    ) -> dict[str, str]:
        return {"id": str(user.id)}


async def test_missing_token_returns_401(test_app: FastAPI, client: AsyncClient) -> None:
    _register_protected_routes(test_app)
    response = await client.get("/_test/me")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


async def test_bearer_token_authenticates_user(
    test_app: FastAPI,
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    _register_protected_routes(test_app)
    user_id = str(uuid.uuid4())
    token = create_access_token(user_id, UserRole.CUSTOMER, test_settings)

    response = await client.get(
        "/_test/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json() == {"id": user_id, "role": "customer"}


async def test_httponly_cookie_authenticates_user(
    test_app: FastAPI,
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    _register_protected_routes(test_app)
    user_id = str(uuid.uuid4())
    token = create_access_token(user_id, UserRole.STAFF, test_settings)

    client.cookies.set(ACCESS_COOKIE_NAME, token)
    response = await client.get("/_test/me")

    assert response.status_code == 200
    assert response.json() == {"id": user_id, "role": "staff"}


async def test_rbac_blocks_customer_and_allows_admin(
    test_app: FastAPI,
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    _register_protected_routes(test_app)
    customer_token = create_access_token(str(uuid.uuid4()), UserRole.CUSTOMER, test_settings)
    admin_token = create_access_token(str(uuid.uuid4()), UserRole.ADMIN, test_settings)

    denied = await client.get(
        "/_test/admin",
        headers={"Authorization": f"Bearer {customer_token}"},
    )
    allowed = await client.get(
        "/_test/admin",
        headers={"Authorization": f"Bearer {admin_token}"},
    )

    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "FORBIDDEN"
    assert allowed.status_code == 200


async def test_revoked_token_is_rejected(
    test_app: FastAPI,
    client: AsyncClient,
    test_settings: Settings,
    fake_redis: FakeRedis,
) -> None:
    _register_protected_routes(test_app)
    token = create_access_token(str(uuid.uuid4()), UserRole.CUSTOMER, test_settings)
    payload = decode_token(token, TokenType.ACCESS, test_settings)
    await blacklist_token(fake_redis, payload.jti, ttl_seconds=60)

    response = await client.get(
        "/_test/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"
