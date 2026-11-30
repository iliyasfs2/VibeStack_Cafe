from uuid import uuid4

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.enums import UserRole
from app.core.security import hash_password
from app.modules.auth.models import User
from app.modules.notifications.providers import DisabledSMSProvider
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.service import NotificationService


async def _login_user(
    client: AsyncClient,
    db_session: AsyncSession,
    role: UserRole,
) -> None:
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
    await client.post(
        "/api/v1/auth/login",
        json={"identifier": email, "password": "StrongPass123!"},
    )


async def test_console_sms_send_status_and_logs(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _login_user(client, db_session, UserRole.CUSTOMER)
    denied = await client.get("/api/v1/admin/notifications/status")
    assert denied.status_code == 403

    await _login_user(client, db_session, UserRole.ADMIN)
    sent = await client.post(
        "/api/v1/admin/notifications/test",
        json={"phone": "09121112233", "message": "Your appointment is tomorrow at 10:00."},
    )
    assert sent.status_code == 200
    body = sent.json()
    assert body["provider"] == "console"
    assert body["status"] == "sent"
    assert body["external_id"] == "console-1"

    status_res = await client.get("/api/v1/admin/notifications/status")
    assert status_res.status_code == 200
    assert status_res.json() == {
        "provider": "console",
        "enabled": True,
        "balance": 100000,
        "recent_failed_count": 0,
    }

    logs_res = await client.get("/api/v1/admin/notifications/logs", params={"status": "sent"})
    assert logs_res.status_code == 200
    assert logs_res.json()["total"] == 1


async def test_disabled_sms_provider_skips_cleanly(
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    _ = test_settings
    service = NotificationService(
        repo=NotificationRepository(db_session),
        provider=DisabledSMSProvider(),
    )

    log = await service.send_sms("09121112233", "Reminder")
    status_out = await service.get_status()

    assert log.status == "skipped"
    assert status_out.enabled is False
    assert status_out.balance is None
