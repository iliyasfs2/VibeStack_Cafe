from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.auth.schemas import _normalize_phone
from app.modules.notifications.models import NotificationStatus


class SendTestSMSRequest(BaseModel):
    phone: str = Field(min_length=10, max_length=20)
    message: str = Field(min_length=1, max_length=500)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        normalized = _normalize_phone(value)
        if not normalized:
            raise ValueError("Phone number is required")
        return normalized


class NotificationLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    recipient_phone: str
    message: str
    provider: str
    status: NotificationStatus
    external_id: str | None
    error_detail: str | None
    created_at: datetime


class NotificationLogListResponse(BaseModel):
    items: list[NotificationLogOut]
    total: int
    limit: int
    offset: int


class SMSProviderStatusOut(BaseModel):
    provider: str
    enabled: bool
    balance: int | None
    recent_failed_count: int
