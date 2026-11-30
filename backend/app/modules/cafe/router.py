from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import AuthenticatedUser, get_current_user, require_roles
from app.core.enums import UserRole
from app.core.exceptions import UnauthorizedError
from app.core.rate_limit import RateLimiter
from app.core.redis import get_redis
from app.modules.cafe.models import OrderStatus
from app.modules.cafe.repository import CafeRepository
from app.modules.cafe.schemas import (
    CafeSalesSummaryOut,
    CafeSettingsOut,
    CafeSettingsUpdateRequest,
    CategoryCreateRequest,
    CategoryOut,
    CategoryUpdateRequest,
    DiscountCreateRequest,
    DiscountOut,
    DiscountUpdateRequest,
    DiscountValidateOut,
    DiscountValidateRequest,
    LoyaltyStatusOut,
    MenuItemAvailabilityRequest,
    MenuItemCreateRequest,
    MenuItemOut,
    MenuItemUpdateRequest,
    OrderFeedbackCreateRequest,
    OrderFeedbackOut,
    OrderOut,
    OrderStatusUpdateRequest,
    PlaceTableOrderRequest,
    PublicMenuBundleOut,
    ReorderRequest,
    TableBulkCreateRequest,
    TableCreateRequest,
    TableOut,
    TableUpdateRequest,
    VerifyOrderPaymentRequest,
    WaiterCallCreateRequest,
    WaiterCallOut,
)
from app.modules.cafe.service import CafeService
from app.modules.payments.gateways import build_payment_gateway
from app.modules.payments.repository import PaymentRepository
from app.modules.payments.service import PaymentService

router = APIRouter(prefix="/cafe", tags=["Cafe - Public"])
admin_router = APIRouter(prefix="/admin/cafe", tags=["Admin - Cafe"])

order_rate_limiter = RateLimiter(
    max_requests=25,
    window_seconds=60,
    key_prefix="rl_cafe_order",
)


def get_cafe_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> CafeService:
    payment_service = PaymentService(
        repo=PaymentRepository(db),
        gateway=build_payment_gateway(settings),
        settings=settings,
    )
    return CafeService(
        repo=CafeRepository(db),
        payment_service=payment_service,
        settings=settings,
    )


async def get_optional_user(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> AuthenticatedUser | None:
    try:
        return await get_current_user(request=request, settings=settings, redis=redis)
    except UnauthorizedError:
        return None


# ============================================================================
# Public / Table QR Customer Endpoints (No Mandatory Registration)
# ============================================================================


@router.get("/menu", response_model=PublicMenuBundleOut)
async def get_public_menu(
    service: Annotated[CafeService, Depends(get_cafe_service)],
    qr_token: Annotated[str | None, Query(max_length=100)] = None,
    table: Annotated[str | None, Query(max_length=100)] = None,
) -> PublicMenuBundleOut:
    return await service.get_public_menu(qr_token=qr_token, table_ref=table)


@router.get("/tables/{qr_token}/menu", response_model=PublicMenuBundleOut)
async def get_table_qr_menu(
    qr_token: str,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> PublicMenuBundleOut:
    return await service.get_public_menu(qr_token=qr_token)


@router.post("/discounts/validate", response_model=DiscountValidateOut)
async def validate_discount(
    data: DiscountValidateRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> DiscountValidateOut:
    return await service.validate_discount_preview(
        code=data.code,
        subtotal_toman=data.subtotal_toman,
    )


@router.post(
    "/orders",
    response_model=OrderOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(order_rate_limiter)],
)
async def place_table_order(
    data: PlaceTableOrderRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    optional_user: Annotated[AuthenticatedUser | None, Depends(get_optional_user)],
) -> OrderOut:
    return await service.place_table_order(
        data=data,
        user_id=optional_user.id if optional_user else None,
    )


@router.post("/orders/{order_id}/verify-payment", response_model=OrderOut)
async def verify_order_payment(
    order_id: UUID,
    data: VerifyOrderPaymentRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderOut:
    return await service.verify_order_payment(
        order_id=order_id,
        authority=data.authority,
        callback_status=data.status,
    )


@router.get("/orders/{order_id}", response_model=OrderOut)
async def get_order_status(
    order_id: UUID,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderOut:
    return await service.get_public_order_status(order_id)


@router.post(
    "/orders/{order_id}/reorder",
    response_model=OrderOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(order_rate_limiter)],
)
async def reorder_previous_order(
    order_id: UUID,
    data: ReorderRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    optional_user: Annotated[AuthenticatedUser | None, Depends(get_optional_user)],
) -> OrderOut:
    return await service.reorder_previous(
        source_order_id=order_id,
        data=data,
        user_id=optional_user.id if optional_user else None,
    )


@router.get("/my-orders", response_model=list[OrderOut])
async def list_my_orders(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[CafeService, Depends(get_cafe_service)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[OrderOut]:
    return await service.list_customer_orders(
        user_id=current_user.id,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/waiter-calls",
    response_model=WaiterCallOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(order_rate_limiter)],
)
async def call_waiter(
    data: WaiterCallCreateRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> WaiterCallOut:
    return await service.create_waiter_call(data)


@router.get("/loyalty/{phone}", response_model=LoyaltyStatusOut)
async def get_loyalty_status(
    phone: str,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> LoyaltyStatusOut:
    return await service.get_loyalty_status(phone)


@router.post(
    "/orders/{order_id}/feedback",
    response_model=OrderFeedbackOut,
    status_code=status.HTTP_201_CREATED,
)
async def submit_order_feedback(
    order_id: UUID,
    data: OrderFeedbackCreateRequest,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderFeedbackOut:
    return await service.submit_order_feedback(order_id=order_id, data=data)


# ============================================================================
# Barista & Cafe Admin Endpoints
# ============================================================================

StaffOrAdmin = Annotated[
    AuthenticatedUser,
    Depends(require_roles(UserRole.ADMIN, UserRole.STAFF)),
]
AdminOnly = Annotated[
    AuthenticatedUser,
    Depends(require_roles(UserRole.ADMIN)),
]


@admin_router.get("/settings", response_model=CafeSettingsOut)
async def get_cafe_settings(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> CafeSettingsOut:
    return await service.get_settings_out()


@admin_router.patch("/settings", response_model=CafeSettingsOut)
async def update_cafe_settings(
    data: CafeSettingsUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> CafeSettingsOut:
    return await service.update_settings(data)


# Categories
@admin_router.get("/categories", response_model=list[CategoryOut])
async def list_admin_categories(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[CategoryOut]:
    cats = await service.list_admin_categories()
    return [CategoryOut.model_validate(c) for c in cats]


@admin_router.post(
    "/categories",
    response_model=CategoryOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_category(
    data: CategoryCreateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> CategoryOut:
    cat = await service.create_category(data)
    return CategoryOut.model_validate(cat)


@admin_router.patch("/categories/{category_id}", response_model=CategoryOut)
async def update_category(
    category_id: UUID,
    data: CategoryUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> CategoryOut:
    cat = await service.update_category(category_id, data)
    return CategoryOut.model_validate(cat)


@admin_router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category(
    category_id: UUID,
    _admin: AdminOnly,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> None:
    await service.delete_category(category_id)


# Menu Items + Instant Stock Toggle
@admin_router.get("/items", response_model=list[MenuItemOut])
async def list_admin_items(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    category_id: UUID | None = None,
) -> list[MenuItemOut]:
    items = await service.list_admin_items(category_id=category_id)
    return [MenuItemOut.model_validate(i) for i in items]


@admin_router.post(
    "/items",
    response_model=MenuItemOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_menu_item(
    data: MenuItemCreateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> MenuItemOut:
    item = await service.create_menu_item(data)
    return MenuItemOut.model_validate(item)


@admin_router.patch("/items/{item_id}", response_model=MenuItemOut)
async def update_menu_item(
    item_id: UUID,
    data: MenuItemUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> MenuItemOut:
    item = await service.update_menu_item(item_id, data)
    return MenuItemOut.model_validate(item)


@admin_router.patch("/items/{item_id}/availability", response_model=MenuItemOut)
async def toggle_menu_item_availability(
    item_id: UUID,
    data: MenuItemAvailabilityRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> MenuItemOut:
    item = await service.set_item_availability(item_id, data.is_available)
    return MenuItemOut.model_validate(item)


@admin_router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_menu_item(
    item_id: UUID,
    _admin: AdminOnly,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> None:
    await service.delete_menu_item(item_id)


# Tables & Printable SVG QR Code per Table
@admin_router.get("/tables", response_model=list[TableOut])
async def list_tables(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[TableOut]:
    return await service.list_tables()


@admin_router.post(
    "/tables",
    response_model=TableOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_table(
    data: TableCreateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> TableOut:
    return await service.create_table(data)


@admin_router.post(
    "/tables/bulk",
    response_model=list[TableOut],
    status_code=status.HTTP_201_CREATED,
)
async def bulk_create_tables(
    data: TableBulkCreateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[TableOut]:
    return await service.bulk_create_tables(data)


@admin_router.patch("/tables/{table_id}", response_model=TableOut)
async def update_table(
    table_id: UUID,
    data: TableUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> TableOut:
    return await service.update_table(table_id, data)


@admin_router.post("/tables/{table_id}/rotate-qr", response_model=TableOut)
async def rotate_table_qr(
    table_id: UUID,
    _admin: AdminOnly,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> TableOut:
    return await service.rotate_table_qr(table_id)


@admin_router.get("/tables/{table_id}/qr.svg")
async def download_table_qr_svg(
    table_id: UUID,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> Response:
    svg = await service.get_table_qr_svg(table_id)
    return Response(content=svg, media_type="image/svg+xml")


@admin_router.delete("/tables/{table_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_table(
    table_id: UUID,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> None:
    await service.delete_table(table_id)


# Discount Codes
@admin_router.get("/discounts", response_model=list[DiscountOut])
async def list_discounts(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[DiscountOut]:
    discounts = await service.list_discounts()
    return [DiscountOut.model_validate(d) for d in discounts]


@admin_router.post(
    "/discounts",
    response_model=DiscountOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_discount(
    data: DiscountCreateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> DiscountOut:
    discount = await service.create_discount(data)
    return DiscountOut.model_validate(discount)


@admin_router.patch("/discounts/{discount_id}", response_model=DiscountOut)
async def update_discount(
    discount_id: UUID,
    data: DiscountUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> DiscountOut:
    discount = await service.update_discount(discount_id, data)
    return DiscountOut.model_validate(discount)


@admin_router.delete("/discounts/{discount_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_discount(
    discount_id: UUID,
    _admin: AdminOnly,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> None:
    await service.delete_discount(discount_id)


# Barista Live Order Queue & Order Management
@admin_router.get("/orders/queue", response_model=list[OrderOut])
async def get_barista_queue(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[OrderOut]:
    return await service.get_barista_queue()


@admin_router.get("/orders", response_model=list[OrderOut])
async def list_admin_orders(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    status_filter: Annotated[OrderStatus | None, Query(alias="status")] = None,
    table_id: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[OrderOut]:
    orders, _ = await service.list_admin_orders(
        status=status_filter,
        table_id=table_id,
        limit=limit,
        offset=offset,
    )
    return orders


@admin_router.patch("/orders/{order_id}/status", response_model=OrderOut)
async def update_order_status(
    order_id: UUID,
    data: OrderStatusUpdateRequest,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderOut:
    return await service.update_order_status(order_id, data.status)


@admin_router.patch("/orders/{order_id}/mark-paid", response_model=OrderOut)
async def mark_order_paid(
    order_id: UUID,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderOut:
    return await service.mark_order_paid(order_id)


# Daily Sales & Top-Selling Items Report
@admin_router.get("/reports/summary", response_model=CafeSalesSummaryOut)
async def get_sales_summary(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    days: Annotated[int, Query(ge=1, le=365)] = 1,
) -> CafeSalesSummaryOut:
    return await service.get_sales_summary(days=days)


# Waiter Calls & Private Customer Feedback
@admin_router.get("/waiter-calls", response_model=list[WaiterCallOut])
async def list_open_waiter_calls(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> list[WaiterCallOut]:
    return await service.list_open_waiter_calls()


@admin_router.patch("/waiter-calls/{call_id}/ack", response_model=WaiterCallOut)
async def acknowledge_waiter_call(
    call_id: UUID,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> WaiterCallOut:
    return await service.acknowledge_waiter_call(call_id)


@admin_router.get("/feedback", response_model=list[OrderFeedbackOut])
async def list_recent_feedbacks(
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
) -> list[OrderFeedbackOut]:
    return await service.list_recent_feedbacks(limit=limit)


@admin_router.patch("/feedback/{feedback_id}/resolve", response_model=OrderFeedbackOut)
async def toggle_feedback_resolved(
    feedback_id: UUID,
    _staff: StaffOrAdmin,
    service: Annotated[CafeService, Depends(get_cafe_service)],
) -> OrderFeedbackOut:
    return await service.toggle_feedback_resolved(feedback_id)
