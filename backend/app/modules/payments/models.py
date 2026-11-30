from enum import StrEnum
from uuid import UUID

from sqlalchemy import Enum, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin, UUIDMixin


class PaymentStatus(StrEnum):
    PENDING = "pending"
    PAID = "paid"
    FAILED = "failed"


class PaymentTransaction(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "payment_transactions"

    user_id: Mapped[UUID] = mapped_column(Uuid, index=True, nullable=False)
    amount_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    gateway: Mapped[str] = mapped_column(String(40), nullable=False)
    authority: Mapped[str | None] = mapped_column(
        String(120), unique=True, index=True, nullable=True
    )
    ref_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[PaymentStatus] = mapped_column(
        Enum(
            PaymentStatus,
            name="payment_status",
            values_callable=lambda x: [e.value for e in x],
        ),
        default=PaymentStatus.PENDING,
        nullable=False,
    )
    idempotency_key: Mapped[str] = mapped_column(
        String(120), unique=True, index=True, nullable=False
    )
    reference_type: Mapped[str] = mapped_column(String(50), index=True, nullable=False)
    reference_id: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    error_detail: Mapped[str | None] = mapped_column(Text, nullable=True)
