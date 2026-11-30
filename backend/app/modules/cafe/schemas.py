import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.cafe.models import (
    DiscountType,
    FeedbackRating,
    OrderPaymentMethod,
    OrderPaymentStatus,
    OrderStatus,
    WaiterCallReason,
)

TIME_HHMM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def _validate_hhmm(value: str | None) -> str | None:
    if value is None or value.strip() == "":
        return None
    cleaned = value.strip()
    if not TIME_HHMM_RE.match(cleaned):
        raise ValueError("Time must be in HH:MM 24-hour format (e.g. 08:30 or 23:00)")
    return cleaned


class CafeSettingsUpdateRequest(BaseModel):
    is_accepting_orders: bool | None = None
    opening_time: str | None = Field(default=None, max_length=5)
    closing_time: str | None = Field(default=None, max_length=5)
    closed_message: str | None = Field(default=None, min_length=2, max_length=255)

    @field_validator("opening_time", "closing_time")
    @classmethod
    def check_hhmm(cls, v: str | None) -> str | None:
        return _validate_hhmm(v)


class CafeSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    is_accepting_orders: bool
    opening_time: str | None
    closing_time: str | None
    closed_message: str
    can_order_now: bool
    status_reason: str | None = None


class CategoryCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    slug: str = Field(min_length=1, max_length=120, pattern=r"^[a-z0-9-]+$")
    description: str | None = Field(default=None, max_length=255)
    sort_order: int = 0
    is_active: bool = True


class CategoryUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    slug: str | None = Field(default=None, min_length=1, max_length=120, pattern=r"^[a-z0-9-]+$")
    description: str | None = Field(default=None, max_length=255)
    sort_order: int | None = None
    is_active: bool | None = None


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    slug: str
    description: str | None
    sort_order: int
    is_active: bool
    created_at: datetime


class MenuItemCreateRequest(BaseModel):
    category_id: UUID
    name: str = Field(min_length=1, max_length=140)
    description: str | None = Field(default=None, max_length=1000)
    price_toman: int = Field(gt=0)
    image_url: str | None = Field(default=None, max_length=500)
    badge: str | None = Field(default=None, max_length=60)
    is_featured: bool = False
    is_available: bool = True
    is_active: bool = True
    sort_order: int = 0


class MenuItemUpdateRequest(BaseModel):
    category_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=140)
    description: str | None = Field(default=None, max_length=1000)
    price_toman: int | None = Field(default=None, gt=0)
    image_url: str | None = Field(default=None, max_length=500)
    badge: str | None = Field(default=None, max_length=60)
    is_featured: bool | None = None
    is_available: bool | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class MenuItemAvailabilityRequest(BaseModel):
    is_available: bool


class MenuItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    category_id: UUID
    name: str
    description: str | None
    price_toman: int
    image_url: str | None
    badge: str | None
    is_featured: bool
    is_available: bool
    is_active: bool
    sort_order: int
    created_at: datetime


class PublicCategoryWithItemsOut(BaseModel):
    category: CategoryOut
    items: list[MenuItemOut]


class PublicTableInfoOut(BaseModel):
    id: UUID
    name: str
    code: str
    qr_token: str | None = None


class PublicMenuBundleOut(BaseModel):
    table: PublicTableInfoOut | None = None
    can_order_now: bool
    closed_reason: str | None = None
    opening_time: str | None = None
    closing_time: str | None = None
    featured_items: list[MenuItemOut]
    categories: list[PublicCategoryWithItemsOut]


class TableCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    is_active: bool = True


class TableBulkCreateRequest(BaseModel):
    start_number: int = Field(default=1, ge=1, le=200)
    end_number: int = Field(default=10, ge=1, le=200)


class TableUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    is_active: bool | None = None


class TableOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    code: str
    qr_token: str
    qr_target_url: str
    is_active: bool
    created_at: datetime


class DiscountCreateRequest(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    discount_type: DiscountType
    value: int = Field(gt=0)
    min_order_toman: int = Field(default=0, ge=0)
    max_discount_toman: int | None = Field(default=None, gt=0)
    max_uses: int | None = Field(default=None, gt=0)
    expires_at: datetime | None = None
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not re.match(r"^[A-Z0-9_-]+$", cleaned):
            raise ValueError("Discount code must contain only English letters, digits, - or _")
        return cleaned


class DiscountUpdateRequest(BaseModel):
    is_active: bool | None = None
    max_uses: int | None = Field(default=None, gt=0)
    expires_at: datetime | None = None


class DiscountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    discount_type: DiscountType
    value: int
    min_order_toman: int
    max_discount_toman: int | None
    max_uses: int | None
    used_count: int
    expires_at: datetime | None
    is_active: bool
    created_at: datetime


class DiscountValidateRequest(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    subtotal_toman: int = Field(gt=0)


class DiscountValidateOut(BaseModel):
    valid: bool
    code: str
    discount_toman: int
    final_total_toman: int
    message: str


class OrderLineInput(BaseModel):
    menu_item_id: UUID
    quantity: int = Field(ge=1, le=50)
    notes: str | None = Field(default=None, max_length=100)


class PlaceTableOrderRequest(BaseModel):
    qr_token: str = Field(min_length=8, max_length=100)
    items: list[OrderLineInput] = Field(min_length=1, max_length=50)
    payment_method: OrderPaymentMethod
    discount_code: str | None = Field(default=None, max_length=50)
    redeem_loyalty: bool = False
    customer_name: str | None = Field(default=None, max_length=100)
    customer_phone: str | None = Field(default=None, max_length=20)
    callback_url: str | None = Field(default=None, max_length=500)


class ReorderRequest(BaseModel):
    reorder_token: str | None = Field(default=None, max_length=100)
    qr_token: str | None = Field(default=None, min_length=8, max_length=100)
    payment_method: OrderPaymentMethod = OrderPaymentMethod.PAY_AT_TABLE
    discount_code: str | None = Field(default=None, max_length=50)
    callback_url: str | None = Field(default=None, max_length=500)


class VerifyOrderPaymentRequest(BaseModel):
    authority: str = Field(min_length=1, max_length=120)
    status: str = Field(default="OK", max_length=20)


class OrderStatusUpdateRequest(BaseModel):
    status: OrderStatus


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    menu_item_id: UUID | None
    item_name_snapshot: str
    unit_price_toman: int
    quantity: int
    line_total_toman: int


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_number: str
    reorder_token: str | None = None
    table_id: UUID
    table_name_snapshot: str
    user_id: UUID | None
    customer_name: str | None
    customer_phone: str | None
    status: OrderStatus
    payment_method: OrderPaymentMethod
    payment_status: OrderPaymentStatus
    payment_authority: str | None
    payment_url: str | None = None
    subtotal_toman: int
    discount_code: str | None
    discount_toman: int
    total_toman: int
    reordered_from_id: UUID | None
    estimated_prep_minutes: int | None = None
    has_feedback: bool = False
    items: list[OrderItemOut]
    created_at: datetime
    updated_at: datetime


class WaiterCallCreateRequest(BaseModel):
    qr_token: str = Field(min_length=8, max_length=100)
    reason: WaiterCallReason = WaiterCallReason.STAFF


class WaiterCallOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    table_id: UUID
    table_name_snapshot: str
    reason: WaiterCallReason
    acknowledged: bool
    created_at: datetime


class LoyaltyStatusOut(BaseModel):
    phone: str
    stamps_count: int
    stamps_target: int = 6
    available_rewards: int
    reward_value_toman: int = 100000
    total_paid_orders: int


class OrderFeedbackCreateRequest(BaseModel):
    rating: FeedbackRating
    comment: str | None = Field(default=None, max_length=300)


class OrderFeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_id: UUID
    table_name_snapshot: str
    order_number_snapshot: str
    customer_name: str | None = None
    customer_phone: str | None = None
    rating: FeedbackRating
    comment: str | None
    resolved: bool = False
    created_at: datetime


class TopSellingItemOut(BaseModel):
    menu_item_id: UUID | None
    name: str
    quantity_sold: int
    revenue_toman: int


class CafeSalesSummaryOut(BaseModel):
    days: int
    total_orders: int
    paid_orders: int
    cancelled_orders: int
    active_queue_orders: int
    active_tables_count: int
    gross_revenue_toman: int
    online_revenue_toman: int
    pay_at_table_revenue_toman: int
    total_discount_given_toman: int
    top_selling_items: list[TopSellingItemOut]
