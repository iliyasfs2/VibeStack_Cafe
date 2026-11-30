import secrets
from datetime import datetime
from enum import StrEnum
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin, UUIDMixin


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [member.value for member in enum_cls]


def generate_qr_token() -> str:
    return secrets.token_urlsafe(18)


def generate_reorder_token() -> str:
    return secrets.token_urlsafe(20)


class OrderStatus(StrEnum):
    PLACED = "placed"
    PREPARING = "preparing"
    READY = "ready"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"


class OrderPaymentMethod(StrEnum):
    ONLINE = "online"
    PAY_AT_TABLE = "pay_at_table"


class OrderPaymentStatus(StrEnum):
    UNPAID = "unpaid"
    PENDING = "pending"
    PAID = "paid"
    FAILED = "failed"


class DiscountType(StrEnum):
    PERCENT = "percent"
    FIXED_TOMAN = "fixed_toman"


class WaiterCallReason(StrEnum):
    STAFF = "staff"
    WATER_NAPKIN = "water_napkin"
    CARD_READER = "card_reader"


class FeedbackRating(StrEnum):
    GREAT = "great"
    OKAY = "okay"
    POOR = "poor"


class CafeSettings(Base, TimestampMixin):
    __tablename__ = "cafe_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    is_accepting_orders: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    opening_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    closing_time: Mapped[str | None] = mapped_column(String(5), nullable=True)
    closed_message: Mapped[str] = mapped_column(
        String(255),
        default="در حال حاضر خارج از ساعت سفارش‌گیری کافه هستیم.",
        nullable=False,
    )


class CafeCategory(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_categories"

    title: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CafeMenuItem(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_menu_items"

    category_id: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("cafe_categories.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    price_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    badge: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_available: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class CafeTable(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_tables"

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    qr_token: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        default=generate_qr_token,
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CafeDiscountCode(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_discount_codes"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True, nullable=False)
    discount_type: Mapped[DiscountType] = mapped_column(
        Enum(
            DiscountType,
            name="cafe_discount_type",
            values_callable=_enum_values,
        ),
        nullable=False,
    )
    value: Mapped[int] = mapped_column(Integer, nullable=False)
    min_order_toman: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_discount_toman: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_uses: Mapped[int | None] = mapped_column(Integer, nullable=True)
    used_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class CafeOrder(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_orders"

    order_number: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    reorder_token: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        default=generate_reorder_token,
        nullable=False,
    )
    table_id: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("cafe_tables.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    table_name_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    user_id: Mapped[UUID | None] = mapped_column(Uuid, index=True, nullable=True)
    customer_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    customer_phone: Mapped[str | None] = mapped_column(String(20), nullable=True)

    status: Mapped[OrderStatus] = mapped_column(
        Enum(
            OrderStatus,
            name="cafe_order_status",
            values_callable=_enum_values,
        ),
        default=OrderStatus.PLACED,
        index=True,
        nullable=False,
    )
    payment_method: Mapped[OrderPaymentMethod] = mapped_column(
        Enum(
            OrderPaymentMethod,
            name="cafe_payment_method",
            values_callable=_enum_values,
        ),
        nullable=False,
    )
    payment_status: Mapped[OrderPaymentStatus] = mapped_column(
        Enum(
            OrderPaymentStatus,
            name="cafe_payment_status",
            values_callable=_enum_values,
        ),
        default=OrderPaymentStatus.UNPAID,
        index=True,
        nullable=False,
    )
    payment_transaction_id: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    payment_authority: Mapped[str | None] = mapped_column(String(120), index=True, nullable=True)

    subtotal_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    discount_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    discount_toman: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    reordered_from_id: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    loyalty_awarded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    items: Mapped[list["CafeOrderItem"]] = relationship(
        back_populates="order",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class CafeOrderItem(Base, UUIDMixin):
    __tablename__ = "cafe_order_items"

    order_id: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("cafe_orders.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    menu_item_id: Mapped[UUID | None] = mapped_column(
        Uuid,
        ForeignKey("cafe_menu_items.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    item_name_snapshot: Mapped[str] = mapped_column(String(140), nullable=False)
    unit_price_toman: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    line_total_toman: Mapped[int] = mapped_column(Integer, nullable=False)

    order: Mapped[CafeOrder] = relationship(back_populates="items")


class CafeWaiterCall(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_waiter_calls"

    table_id: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("cafe_tables.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    table_name_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    reason: Mapped[WaiterCallReason] = mapped_column(
        Enum(
            WaiterCallReason,
            name="cafe_waiter_call_reason",
            values_callable=_enum_values,
        ),
        default=WaiterCallReason.STAFF,
        nullable=False,
    )
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)


class CafeLoyaltyAccount(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_loyalty_accounts"

    phone: Mapped[str] = mapped_column(String(20), unique=True, index=True, nullable=False)
    stamps_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    available_rewards: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_paid_orders: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class CafeOrderFeedback(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "cafe_order_feedbacks"

    order_id: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("cafe_orders.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    table_name_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    order_number_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    rating: Mapped[FeedbackRating] = mapped_column(
        Enum(
            FeedbackRating,
            name="cafe_feedback_rating",
            values_callable=_enum_values,
        ),
        nullable=False,
    )
    comment: Mapped[str | None] = mapped_column(String(300), nullable=True)
    resolved: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
