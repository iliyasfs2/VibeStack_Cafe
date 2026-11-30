from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, hash_password
from app.modules.auth.models import User


async def _create_admin(db_session: AsyncSession) -> User:
    admin = User(
        full_name="System Admin",
        email="admin@vibestack.dev",
        phone="09120000000",
        hashed_password=hash_password("AdminPass123!"),
        role=UserRole.ADMIN,
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()
    await db_session.refresh(admin)
    return admin


async def test_register_with_email_and_phone_and_duplicate_checks(
    client: AsyncClient,
) -> None:
    res = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Ali Rezaei",
            "email": "Ali@Example.com",
            "password": "StrongPassword123",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["user"]["email"] == "ali@example.com"
    assert body["user"]["role"] == "customer"
    assert body["access_token"]
    assert ACCESS_COOKIE_NAME in res.cookies

    dup_email = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Another User",
            "email": "ali@example.com",
            "password": "StrongPassword123",
        },
    )
    assert dup_email.status_code == 409
    assert dup_email.json()["error"]["code"] == "CONFLICT"

    phone_res = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Sara Karimi",
            "phone": "09121112233",
            "password": "StrongPassword123",
        },
    )
    assert phone_res.status_code == 201
    assert phone_res.json()["user"]["phone"] == "09121112233"

    dup_phone = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Sara Two",
            "phone": "09121112233",
            "password": "StrongPassword123",
        },
    )
    assert dup_phone.status_code == 409


async def test_register_validation_errors(client: AsyncClient) -> None:
    missing_contact = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "No Contact", "password": "StrongPassword123"},
    )
    assert missing_contact.status_code == 422

    bad_phone = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "Bad Phone", "phone": "123", "password": "StrongPassword123"},
    )
    assert bad_phone.status_code == 422


async def test_login_by_email_and_phone_and_wrong_password(
    client: AsyncClient,
) -> None:
    await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Nima",
            "email": "nima@example.com",
            "phone": "09123334455",
            "password": "MySecretPassword1",
        },
    )
    client.cookies.clear()

    by_email = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "NIMA@example.com", "password": "MySecretPassword1"},
    )
    assert by_email.status_code == 200

    client.cookies.clear()
    by_phone = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "09123334455", "password": "MySecretPassword1"},
    )
    assert by_phone.status_code == 200

    wrong_pw = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "09123334455", "password": "WrongPassword"},
    )
    assert wrong_pw.status_code == 401


async def test_profile_update_and_change_password(client: AsyncClient) -> None:
    await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Old Name",
            "email": "user@example.com",
            "password": "OldPassword123",
        },
    )

    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["full_name"] == "Old Name"

    updated = await client.patch("/api/v1/auth/me", json={"full_name": "New Name"})
    assert updated.status_code == 200
    assert updated.json()["full_name"] == "New Name"

    wrong_change = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "WrongOldPassword", "new_password": "NewPassword123"},
    )
    assert wrong_change.status_code == 400

    ok_change = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPassword123", "new_password": "NewPassword123"},
    )
    assert ok_change.status_code == 204

    client.cookies.clear()
    login_new = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "user@example.com", "password": "NewPassword123"},
    )
    assert login_new.status_code == 200


async def test_refresh_token_rotation_and_logout(client: AsyncClient) -> None:
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Token Tester",
            "email": "token@example.com",
            "password": "StrongPassword123",
        },
    )
    old_refresh = reg.cookies.get(REFRESH_COOKIE_NAME)
    assert old_refresh is not None

    refreshed = await client.post("/api/v1/auth/refresh")
    assert refreshed.status_code == 200
    new_refresh = refreshed.cookies.get(REFRESH_COOKIE_NAME)
    assert new_refresh is not None
    assert new_refresh != old_refresh

    reused = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": old_refresh},
    )
    assert reused.status_code == 401

    logged_out = await client.post("/api/v1/auth/logout")
    assert logged_out.status_code == 204

    me_after = await client.get("/api/v1/auth/me")
    assert me_after.status_code == 401


async def test_admin_user_management_and_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _create_admin(db_session)

    reg_customer = await client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Normal Customer",
            "email": "customer@example.com",
            "password": "StrongPassword123",
        },
    )
    customer_id = reg_customer.json()["user"]["id"]

    forbidden = await client.get("/api/v1/admin/users")
    assert forbidden.status_code == 403

    client.cookies.clear()
    admin_login = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@vibestack.dev", "password": "AdminPass123!"},
    )
    admin_id = admin_login.json()["user"]["id"]

    listed = await client.get("/api/v1/admin/users", params={"search": "Customer"})
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["id"] == customer_id

    self_deactivate = await client.patch(
        f"/api/v1/admin/users/{admin_id}",
        json={"is_active": False},
    )
    assert self_deactivate.status_code == 400

    promoted = await client.patch(
        f"/api/v1/admin/users/{customer_id}",
        json={"role": "staff", "is_active": False},
    )
    assert promoted.status_code == 200
    assert promoted.json()["role"] == "staff"
    assert promoted.json()["is_active"] is False

    client.cookies.clear()
    inactive_login = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "customer@example.com", "password": "StrongPassword123"},
    )
    assert inactive_login.status_code == 403
