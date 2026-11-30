from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import AuthenticatedUser, require_roles
from app.core.enums import UserRole
from app.modules.notifications.models import NotificationStatus
from app.modules.notifications.providers import build_sms_provider
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.schemas import (
    NotificationLogListResponse,
    NotificationLogOut,
    SendTestSMSRequest,
    SMSProviderStatusOut,
)
from app.modules.notifications.service import NotificationService

admin_router = APIRouter(prefix="/admin/notifications", tags=["Admin - Notifications"])


def get_notification_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> NotificationService:
    provider = build_sms_provider(settings)
    return NotificationService(repo=NotificationRepository(db), provider=provider)


async def get_sms_health_snapshot(db: AsyncSession, settings: Settings) -> dict[str, object]:
    service = get_notification_service(db=db, settings=settings)
    status_out = await service.get_status()
    return status_out.model_dump()


@admin_router.get("/status", response_model=SMSProviderStatusOut)
async def get_sms_status(
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[NotificationService, Depends(get_notification_service)],
) -> SMSProviderStatusOut:
    return await service.get_status()


@admin_router.get("/logs", response_model=NotificationLogListResponse)
async def list_notification_logs(
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[NotificationService, Depends(get_notification_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    status: NotificationStatus | None = None,
) -> NotificationLogListResponse:
    items, total = await service.list_logs(limit=limit, offset=offset, status=status)
    return NotificationLogListResponse(
        items=[NotificationLogOut.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@admin_router.post("/test", response_model=NotificationLogOut)
async def send_test_sms(
    data: SendTestSMSRequest,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[NotificationService, Depends(get_notification_service)],
) -> NotificationLogOut:
    log = await service.send_sms(phone=data.phone, message=data.message)
    return NotificationLogOut.model_validate(log)
