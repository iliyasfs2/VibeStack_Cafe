from uuid import uuid4

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import hash_password
from app.modules.auth.models import User


async def _create_and_login(
    client: AsyncClient,
    db_session: AsyncSession,
    role: UserRole = UserRole.CUSTOMER,
) -> str:
    email = f"{role.value}-{uuid4().hex[:6]}@vibestack.dev"
    user = User(
        full_name=role.value,
        email=email,
        hashed_password=hash_password("StrongPass123!"),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.flush()
    client.cookies.clear()
    res = await client.post(
        "/api/v1/auth/login",
        json={"identifier": email, "password": "StrongPass123!"},
    )
    return str(res.json()["user"]["id"])


async def test_payment_initiate_idempotency_and_verify(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _create_and_login(client, db_session, UserRole.CUSTOMER)
    idem_key = f"order-{uuid4().hex}"

    first = await client.post(
        "/api/v1/payments/initiate",
        json={
            "amount_toman": 150000,
            "description": "Cafe Order #101",
            "reference_type": "order",
            "reference_id": "101",
            "idempotency_key": idem_key,
        },
    )
    assert first.status_code == 200
    first_tx = first.json()["transaction"]
    assert first_tx["status"] == "pending"
    authority = first_tx["authority"]
    assert authority.startswith("MOCK-")

    duplicate = await client.post(
        "/api/v1/payments/initiate",
        json={
            "amount_toman": 150000,
            "description": "Cafe Order #101",
            "reference_type": "order",
            "reference_id": "101",
            "idempotency_key": idem_key,
        },
    )
    assert duplicate.status_code == 200
    assert duplicate.json()["transaction"]["id"] == first_tx["id"]

    verified = await client.post(
        "/api/v1/payments/verify",
        json={"authority": authority, "status": "OK"},
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "paid"
    assert verified.json()["ref_id"].startswith("REF-")

    verified_again = await client.post(
        "/api/v1/payments/verify",
        json={"authority": authority, "status": "OK"},
    )
    assert verified_again.status_code == 200
    assert verified_again.json()["status"] == "paid"


async def test_payment_cancellation_and_ownership_protection(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _create_and_login(client, db_session, UserRole.CUSTOMER)
    init = await client.post(
        "/api/v1/payments/initiate",
        json={
            "amount_toman": 200000,
            "description": "Clinic Deposit",
            "reference_type": "booking",
            "reference_id": "B-55",
            "idempotency_key": f"booking-{uuid4().hex}",
        },
    )
    authority = init.json()["transaction"]["authority"]

    await _create_and_login(client, db_session, UserRole.CUSTOMER)
    hijack = await client.post(
        "/api/v1/payments/verify",
        json={"authority": authority, "status": "OK"},
    )
    assert hijack.status_code == 403

    init_two = await client.post(
        "/api/v1/payments/initiate",
        json={
            "amount_toman": 90000,
            "description": "Order #202",
            "reference_type": "order",
            "reference_id": "202",
            "idempotency_key": f"order-{uuid4().hex}",
        },
    )
    auth_two = init_two.json()["transaction"]["authority"]
    canceled = await client.post(
        "/api/v1/payments/verify",
        json={"authority": auth_two, "status": "NOK"},
    )
    assert canceled.status_code == 200
    assert canceled.json()["status"] == "failed"

    my_list = await client.get("/api/v1/payments/my")
    assert my_list.status_code == 200
    assert my_list.json()["total"] == 1

    await _create_and_login(client, db_session, UserRole.ADMIN)
    admin_list = await client.get("/api/v1/admin/payments")
    assert admin_list.status_code == 200
    assert admin_list.json()["total"] == 2
