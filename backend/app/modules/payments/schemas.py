from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.payments.models import PaymentStatus


class PaymentInitiateRequest(BaseModel):
    amount_toman: int = Field(gt=0, le=500_000_000)
    description: str = Field(min_length=2, max_length=255)
    reference_type: str = Field(min_length=2, max_length=50)
    reference_id: str = Field(min_length=1, max_length=120)
    idempotency_key: str = Field(min_length=4, max_length=120)
    callback_url: str | None = Field(default=None, max_length=500)


class PaymentVerifyRequest(BaseModel):
    authority: str = Field(min_length=4, max_length=120)
    status: str = Field(default="OK", max_length=20)


class PaymentTransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    amount_toman: int
    description: str
    gateway: str
    authority: str | None
    ref_id: str | None
    status: PaymentStatus
    idempotency_key: str
    reference_type: str
    reference_id: str
    error_detail: str | None
    created_at: datetime


class PaymentInitiateResponse(BaseModel):
    transaction: PaymentTransactionOut
    payment_url: str


class PaymentListResponse(BaseModel):
    items: list[PaymentTransactionOut]
    total: int
    limit: int
    offset: int
