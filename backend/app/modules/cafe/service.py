import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

from app.core.config import Settings
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
)
from app.modules.cafe.models import (
    CafeCategory,
    CafeDiscountCode,
    CafeLoyaltyAccount,
    CafeMenuItem,
    CafeOrder,
    CafeOrderFeedback,
    CafeOrderItem,
    CafeTable,
    CafeWaiterCall,
    DiscountType,
    OrderPaymentMethod,
    OrderPaymentStatus,
    OrderStatus,
    generate_qr_token,
    generate_reorder_token,
)
from app.modules.cafe.qr import build_table_qr_target_url, generate_qr_svg
from app.modules.cafe.repository import CafeRepository
from app.modules.cafe.schemas import (
    CafeSalesSummaryOut,
    CafeSettingsOut,
    CafeSettingsUpdateRequest,
    CategoryCreateRequest,
    CategoryOut,
    CategoryUpdateRequest,
    DiscountCreateRequest,
    DiscountUpdateRequest,
    DiscountValidateOut,
    LoyaltyStatusOut,
    MenuItemCreateRequest,
    MenuItemOut,
    MenuItemUpdateRequest,
    OrderFeedbackCreateRequest,
    OrderFeedbackOut,
    OrderLineInput,
    OrderOut,
    PlaceTableOrderRequest,
    PublicCategoryWithItemsOut,
    PublicMenuBundleOut,
    PublicTableInfoOut,
    ReorderRequest,
    TableBulkCreateRequest,
    TableCreateRequest,
    TableOut,
    TableUpdateRequest,
    TopSellingItemOut,
    WaiterCallCreateRequest,
    WaiterCallOut,
)
from app.modules.payments.models import PaymentStatus
from app.modules.payments.schemas import PaymentInitiateRequest
from app.modules.payments.service import PaymentService

TEHRAN_TZ = timezone(timedelta(hours=3, minutes=30))
GUEST_PAYMENT_USER_ID = UUID("00000000-0000-0000-0000-00000000cafe")
LOYALTY_TARGET_STAMPS = 6
LOYALTY_REWARD_TOMAN = 100000
IRAN_PHONE_RE = re.compile(r"^09\d{9}$")


def _normalize_iran_phone(raw: str | None) -> str | None:
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw.strip())
    if digits.startswith("989") and len(digits) == 12:
        digits = f"0{digits[2:]}"
    elif digits.startswith("9") and len(digits) == 10:
        digits = f"0{digits}"
    if IRAN_PHONE_RE.match(digits):
        return digits
    return None

ALLOWED_STATUS_TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    OrderStatus.PLACED: {OrderStatus.PREPARING, OrderStatus.READY, OrderStatus.CANCELLED},
    OrderStatus.PREPARING: {OrderStatus.READY, OrderStatus.DELIVERED, OrderStatus.CANCELLED},
    OrderStatus.READY: {OrderStatus.DELIVERED, OrderStatus.CANCELLED},
    OrderStatus.DELIVERED: set(),
    OrderStatus.CANCELLED: set(),
}


@dataclass(slots=True)
class _SoldItemBucket:
    menu_item_id: UUID | None
    name: str
    qty: int = 0
    revenue: int = 0


def _hhmm_to_minutes(hhmm: str) -> int:
    hour_str, minute_str = hhmm.split(":")
    return int(hour_str) * 60 + int(minute_str)


def _generate_order_number() -> str:
    now_tehran = datetime.now(TEHRAN_TZ)
    suffix = secrets.randbelow(9000) + 1000
    return f"CF-{now_tehran:%m%d}-{suffix}"


class CafeService:
    def __init__(
        self,
        repo: CafeRepository,
        payment_service: PaymentService,
        settings: Settings,
    ) -> None:
        self.repo = repo
        self.payment_service = payment_service
        self.settings = settings

    @staticmethod
    def evaluate_ordering_window(
        is_accepting_orders: bool,
        opening_time: str | None,
        closing_time: str | None,
        closed_message: str,
        now_utc: datetime | None = None,
    ) -> tuple[bool, str | None]:
        if not is_accepting_orders:
            return False, closed_message

        if opening_time and closing_time:
            current_utc = now_utc or datetime.now(UTC)
            tehran_now = current_utc.astimezone(TEHRAN_TZ)
            now_min = tehran_now.hour * 60 + tehran_now.minute
            open_min = _hhmm_to_minutes(opening_time)
            close_min = _hhmm_to_minutes(closing_time)

            if open_min < close_min:
                is_open = open_min <= now_min < close_min
            elif open_min > close_min:
                # Supports overnight cafe hours such as 18:00 -> 02:00
                is_open = now_min >= open_min or now_min < close_min
            else:
                is_open = True

            if not is_open:
                return (
                    False,
                    f"{closed_message} (ساعت سفارش‌گیری: {opening_time} تا {closing_time})",
                )

        return True, None

    def _to_table_out(self, table: CafeTable) -> TableOut:
        return TableOut(
            id=table.id,
            name=table.name,
            code=table.code,
            qr_token=table.qr_token,
            qr_target_url=build_table_qr_target_url(self.settings.APP_BASE_URL, table.qr_token),
            is_active=table.is_active,
            created_at=table.created_at,
        )

    @staticmethod
    def _to_order_out(
        order: CafeOrder,
        payment_url: str | None = None,
        include_reorder_token: bool = False,
        estimated_prep_minutes: int | None = None,
        has_feedback: bool = False,
    ) -> OrderOut:
        base = OrderOut.model_validate(order)
        return base.model_copy(
            update={
                "payment_url": payment_url,
                "reorder_token": order.reorder_token if include_reorder_token else None,
                "estimated_prep_minutes": estimated_prep_minutes,
                "has_feedback": has_feedback,
            }
        )

    async def _compute_estimated_prep_minutes(self, order: CafeOrder) -> int | None:
        if order.status not in (OrderStatus.PLACED, OrderStatus.PREPARING):
            return None
        queue = await self.repo.list_barista_queue()
        order_ts = (
            order.created_at.replace(tzinfo=UTC)
            if order.created_at.tzinfo is None
            else order.created_at
        )
        ahead_cups = 0
        for q_order in queue:
            q_ts = (
                q_order.created_at.replace(tzinfo=UTC)
                if q_order.created_at.tzinfo is None
                else q_order.created_at
            )
            if q_order.status in (OrderStatus.PLACED, OrderStatus.PREPARING) and (
                q_ts <= order_ts or q_order.id == order.id
            ):
                ahead_cups += sum(line.quantity for line in q_order.items)
        base_mins = min(25, max(4, 2 + ahead_cups * 2))
        if order.status == OrderStatus.PREPARING:
            return max(2, base_mins - 2)
        return base_mins

    async def _award_loyalty_if_eligible(self, order: CafeOrder) -> None:
        if order.loyalty_awarded or order.payment_status != OrderPaymentStatus.PAID:
            return
        norm_phone = _normalize_iran_phone(order.customer_phone)
        if not norm_phone:
            return
        account = await self.repo.get_loyalty_by_phone(norm_phone)
        if account is None:
            account = CafeLoyaltyAccount(
                phone=norm_phone,
                stamps_count=0,
                available_rewards=0,
                total_paid_orders=0,
            )
        account.total_paid_orders += 1
        account.stamps_count += 1
        if account.stamps_count >= LOYALTY_TARGET_STAMPS:
            account.available_rewards += account.stamps_count // LOYALTY_TARGET_STAMPS
            account.stamps_count = account.stamps_count % LOYALTY_TARGET_STAMPS
        await self.repo.save_loyalty(account)
        order.loyalty_awarded = True

    # Settings
    async def get_settings_out(self, now_utc: datetime | None = None) -> CafeSettingsOut:
        cfg = await self.repo.get_or_create_settings()
        can_order, reason = self.evaluate_ordering_window(
            is_accepting_orders=cfg.is_accepting_orders,
            opening_time=cfg.opening_time,
            closing_time=cfg.closing_time,
            closed_message=cfg.closed_message,
            now_utc=now_utc,
        )
        return CafeSettingsOut(
            is_accepting_orders=cfg.is_accepting_orders,
            opening_time=cfg.opening_time,
            closing_time=cfg.closing_time,
            closed_message=cfg.closed_message,
            can_order_now=can_order,
            status_reason=reason,
        )

    async def update_settings(self, data: CafeSettingsUpdateRequest) -> CafeSettingsOut:
        cfg = await self.repo.get_or_create_settings()
        payload = data.model_dump(exclude_unset=True)
        for field, value in payload.items():
            setattr(cfg, field, value)
        await self.repo.save_settings(cfg)
        return await self.get_settings_out()

    # Categories
    async def list_admin_categories(self) -> list[CafeCategory]:
        return await self.repo.list_categories(active_only=False)

    async def create_category(self, data: CategoryCreateRequest) -> CafeCategory:
        existing = await self.repo.get_category_by_slug(data.slug)
        if existing:
            raise ConflictError("Category slug already exists")
        category = CafeCategory(**data.model_dump())
        return await self.repo.create_category(category)

    async def update_category(
        self,
        category_id: UUID,
        data: CategoryUpdateRequest,
    ) -> CafeCategory:
        category = await self.repo.get_category_by_id(category_id)
        if not category:
            raise NotFoundError("Category not found")
        updates = data.model_dump(exclude_unset=True)
        if "slug" in updates and updates["slug"] != category.slug:
            dup = await self.repo.get_category_by_slug(updates["slug"])
            if dup:
                raise ConflictError("Category slug already exists")
        for field, value in updates.items():
            setattr(category, field, value)
        return await self.repo.save_category(category)

    async def delete_category(self, category_id: UUID) -> None:
        category = await self.repo.get_category_by_id(category_id)
        if not category:
            raise NotFoundError("Category not found")
        await self.repo.delete_category(category)

    # Menu Items
    async def list_admin_items(self, category_id: UUID | None = None) -> list[CafeMenuItem]:
        return await self.repo.list_menu_items(category_id=category_id, active_only=False)

    async def create_menu_item(self, data: MenuItemCreateRequest) -> CafeMenuItem:
        category = await self.repo.get_category_by_id(data.category_id)
        if not category:
            raise NotFoundError("Category not found")
        item = CafeMenuItem(**data.model_dump())
        return await self.repo.create_menu_item(item)

    async def update_menu_item(
        self,
        item_id: UUID,
        data: MenuItemUpdateRequest,
    ) -> CafeMenuItem:
        item = await self.repo.get_menu_item_by_id(item_id)
        if not item:
            raise NotFoundError("Menu item not found")
        updates = data.model_dump(exclude_unset=True)
        if "category_id" in updates and updates["category_id"] is not None:
            cat = await self.repo.get_category_by_id(updates["category_id"])
            if not cat:
                raise NotFoundError("Target category not found")
        for field, value in updates.items():
            setattr(item, field, value)
        return await self.repo.save_menu_item(item)

    async def set_item_availability(self, item_id: UUID, is_available: bool) -> CafeMenuItem:
        item = await self.repo.get_menu_item_by_id(item_id)
        if not item:
            raise NotFoundError("Menu item not found")
        item.is_available = is_available
        return await self.repo.save_menu_item(item)

    async def delete_menu_item(self, item_id: UUID) -> None:
        item = await self.repo.get_menu_item_by_id(item_id)
        if not item:
            raise NotFoundError("Menu item not found")
        await self.repo.delete_menu_item(item)

    # Public Menu & Table QR Resolution
    async def get_public_menu(
        self,
        qr_token: str | None = None,
        table_ref: str | None = None,
        now_utc: datetime | None = None,
    ) -> PublicMenuBundleOut:
        table_out: PublicTableInfoOut | None = None
        if qr_token is not None:
            table = await self.repo.get_table_by_qr_token(qr_token.strip())
            if not table or not table.is_active:
                raise NotFoundError("Active table not found for this QR code")
            table_out = PublicTableInfoOut(
                id=table.id,
                name=table.name,
                code=table.code,
                qr_token=table.qr_token,
            )
        elif table_ref is not None and table_ref.strip():
            clean_ref = table_ref.strip()
            digit_map = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
            ascii_ref = clean_ref.translate(digit_map)
            matched = await self.repo.get_table_by_qr_token(clean_ref)
            if not matched or not matched.is_active:
                active_tables = await self.repo.list_tables(active_only=True)
                target_code = f"T{ascii_ref}" if ascii_ref.isdigit() else ascii_ref.upper()
                target_name = f"میز {ascii_ref}" if ascii_ref.isdigit() else ascii_ref
                for tbl in active_tables:
                    tbl_name_ascii = tbl.name.strip().translate(digit_map)
                    if (
                        tbl.code.upper() == target_code
                        or tbl.code.upper() == ascii_ref.upper()
                        or tbl_name_ascii == target_name
                    ):
                        matched = tbl
                        break
            if not matched or not matched.is_active:
                raise NotFoundError("میز مورد نظر یافت نشد یا فعال نیست")
            table_out = PublicTableInfoOut(
                id=matched.id,
                name=matched.name,
                code=matched.code,
                qr_token=matched.qr_token,
            )

        cfg = await self.repo.get_or_create_settings()
        can_order, reason = self.evaluate_ordering_window(
            is_accepting_orders=cfg.is_accepting_orders,
            opening_time=cfg.opening_time,
            closing_time=cfg.closing_time,
            closed_message=cfg.closed_message,
            now_utc=now_utc,
        )

        categories = await self.repo.list_categories(active_only=True)
        all_items = await self.repo.list_menu_items(active_only=True)

        items_by_cat: dict[UUID, list[MenuItemOut]] = {c.id: [] for c in categories}
        featured: list[MenuItemOut] = []
        for item in all_items:
            if item.category_id in items_by_cat:
                validated = MenuItemOut.model_validate(item)
                items_by_cat[item.category_id].append(validated)
                if item.is_featured:
                    featured.append(validated)

        grouped = [
            PublicCategoryWithItemsOut(
                category=CategoryOut.model_validate(cat),
                items=items_by_cat[cat.id],
            )
            for cat in categories
        ]

        return PublicMenuBundleOut(
            table=table_out,
            can_order_now=can_order,
            closed_reason=reason,
            opening_time=cfg.opening_time,
            closing_time=cfg.closing_time,
            featured_items=featured,
            categories=grouped,
        )

    # Tables & Per-Table QR SVG
    async def list_tables(self) -> list[TableOut]:
        tables = await self.repo.list_tables(active_only=True)
        return [self._to_table_out(t) for t in tables]

    async def _generate_unique_table_code(self, name: str) -> str:
        digit_map = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
        ascii_name = name.translate(digit_map)
        match = re.search(r"\d+", ascii_name)
        if match:
            base = f"T{int(match.group(0))}"
            if not await self.repo.get_table_by_code(base):
                return base
        idx = 1
        while idx <= 500:
            cand = f"T{idx}"
            if not await self.repo.get_table_by_code(cand):
                return cand
            idx += 1
        return f"TBL-{generate_qr_token()[:6].upper()}"

    async def create_table(self, data: TableCreateRequest) -> TableOut:
        clean_name = data.name.strip()
        if data.code and data.code.strip():
            normalized_code = data.code.strip().upper()
            if await self.repo.get_table_by_code(normalized_code):
                raise ConflictError("Table code already exists")
        else:
            normalized_code = await self._generate_unique_table_code(clean_name)

        table = CafeTable(
            name=clean_name,
            code=normalized_code,
            qr_token=generate_qr_token(),
            is_active=data.is_active,
        )
        saved = await self.repo.create_table(table)
        return self._to_table_out(saved)

    async def bulk_create_tables(self, data: TableBulkCreateRequest) -> list[TableOut]:
        if data.end_number < data.start_number:
            raise BadRequestError("شماره پایان باید بزرگ‌تر یا مساوی شماره شروع باشد")
        if (data.end_number - data.start_number + 1) > 50:
            raise BadRequestError("حداکثر 50 میز را می‌توانید یکجا ایجاد کنید")

        existing = await self.repo.list_tables(active_only=True)
        digit_map = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
        existing_names = {t.name.strip().translate(digit_map) for t in existing}

        created_list: list[TableOut] = []
        for num in range(data.start_number, data.end_number + 1):
            tbl_name = f"میز {num}"
            if tbl_name in existing_names:
                continue
            code = await self._generate_unique_table_code(tbl_name)
            table = CafeTable(
                name=tbl_name,
                code=code,
                qr_token=generate_qr_token(),
                is_active=True,
            )
            saved = await self.repo.create_table(table)
            existing_names.add(tbl_name)
            created_list.append(self._to_table_out(saved))

        return created_list

    async def update_table(self, table_id: UUID, data: TableUpdateRequest) -> TableOut:
        table = await self.repo.get_table_by_id(table_id)
        if not table:
            raise NotFoundError("Table not found")
        updates = data.model_dump(exclude_unset=True)
        if "code" in updates and updates["code"] is not None:
            norm = updates["code"].strip().upper()
            if norm != table.code and await self.repo.get_table_by_code(norm):
                raise ConflictError("Table code already exists")
            updates["code"] = norm
        for field, value in updates.items():
            setattr(table, field, value)
        saved = await self.repo.save_table(table)
        return self._to_table_out(saved)

    async def rotate_table_qr(self, table_id: UUID) -> TableOut:
        table = await self.repo.get_table_by_id(table_id)
        if not table:
            raise NotFoundError("Table not found")
        table.qr_token = generate_qr_token()
        saved = await self.repo.save_table(table)
        return self._to_table_out(saved)

    async def delete_table(self, table_id: UUID) -> None:
        table = await self.repo.get_table_by_id(table_id)
        if not table:
            raise NotFoundError("Table not found")
        open_orders = await self.repo.count_table_orders(table_id, open_only=True)
        if open_orders > 0:
            raise BadRequestError("این میز سفارش فعال دارد؛ ابتدا سفارش آن را تحویل یا لغو کنید")
        total_orders = await self.repo.count_table_orders(table_id, open_only=False)
        if total_orders == 0:
            await self.repo.delete_table(table)
        else:
            table.is_active = False
            table.code = f"ARCH-{table.id.hex[:8].upper()}"
            table.qr_token = generate_qr_token()
            await self.repo.save_table(table)

    async def get_table_qr_svg(self, table_id: UUID) -> str:
        table = await self.repo.get_table_by_id(table_id)
        if not table:
            raise NotFoundError("Table not found")
        url = build_table_qr_target_url(self.settings.APP_BASE_URL, table.qr_token)
        return generate_qr_svg(url)

    # Discounts
    async def list_discounts(self) -> list[CafeDiscountCode]:
        return await self.repo.list_discounts()

    async def create_discount(self, data: DiscountCreateRequest) -> CafeDiscountCode:
        if data.discount_type == DiscountType.PERCENT and data.value > 100:
            raise BadRequestError("Percent discount cannot exceed 100")
        if await self.repo.get_discount_by_code(data.code):
            raise ConflictError("Discount code already exists")
        discount = CafeDiscountCode(**data.model_dump())
        return await self.repo.create_discount(discount)

    async def update_discount(
        self,
        discount_id: UUID,
        data: DiscountUpdateRequest,
    ) -> CafeDiscountCode:
        discount = await self.repo.get_discount_by_id(discount_id)
        if not discount:
            raise NotFoundError("Discount code not found")
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(discount, field, value)
        return await self.repo.save_discount(discount)

    async def delete_discount(self, discount_id: UUID) -> None:
        discount = await self.repo.get_discount_by_id(discount_id)
        if not discount:
            raise NotFoundError("Discount code not found")
        await self.repo.delete_discount(discount)

    async def _resolve_valid_discount(
        self,
        raw_code: str,
        subtotal_toman: int,
    ) -> tuple[CafeDiscountCode, int]:
        cleaned = raw_code.strip().upper()
        discount = await self.repo.get_discount_by_code(cleaned)
        if not discount or not discount.is_active:
            raise BadRequestError("کد تخفیف معتبر نیست یا غیرفعال شده است")

        if discount.expires_at is not None:
            exp = discount.expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if datetime.now(UTC) >= exp:
                raise BadRequestError("مهلت استفاده از این کد تخفیف به پایان رسیده است")

        if discount.max_uses is not None and discount.used_count >= discount.max_uses:
            raise BadRequestError("ظرفیت استفاده از این کد تخفیف تکمیل شده است")

        if subtotal_toman < discount.min_order_toman:
            raise BadRequestError(
                f"حداقل مبلغ سفارش برای این کد تخفیف {discount.min_order_toman} تومان است"
            )

        if discount.discount_type == DiscountType.PERCENT:
            amount = (subtotal_toman * discount.value) // 100
            if discount.max_discount_toman is not None:
                amount = min(amount, discount.max_discount_toman)
        else:
            amount = discount.value

        amount = min(amount, subtotal_toman)
        return discount, amount

    async def validate_discount_preview(
        self,
        code: str,
        subtotal_toman: int,
    ) -> DiscountValidateOut:
        try:
            discount, amount = await self._resolve_valid_discount(code, subtotal_toman)
            return DiscountValidateOut(
                valid=True,
                code=discount.code,
                discount_toman=amount,
                final_total_toman=subtotal_toman - amount,
                message="کد تخفیف با موفقیت اعمال شد",
            )
        except BadRequestError as exc:
            return DiscountValidateOut(
                valid=False,
                code=code.strip().upper(),
                discount_toman=0,
                final_total_toman=subtotal_toman,
                message=exc.message,
            )

    # Order Placement, Online/Table Payment & Reorder
    async def place_table_order(
        self,
        data: PlaceTableOrderRequest,
        user_id: UUID | None = None,
        reordered_from_id: UUID | None = None,
        now_utc: datetime | None = None,
    ) -> OrderOut:
        cfg = await self.repo.get_or_create_settings()
        can_order, closed_reason = self.evaluate_ordering_window(
            is_accepting_orders=cfg.is_accepting_orders,
            opening_time=cfg.opening_time,
            closing_time=cfg.closing_time,
            closed_message=cfg.closed_message,
            now_utc=now_utc,
        )
        if not can_order:
            raise BadRequestError(closed_reason or cfg.closed_message)

        table = await self.repo.get_table_by_qr_token(data.qr_token.strip())
        if not table or not table.is_active:
            raise NotFoundError("میز انتخاب‌شده معتبر یا فعال نیست")

        # Consolidate duplicate lines cleanly (preserving distinct customizations)
        merged_quantities: dict[tuple[UUID, str], int] = {}
        unique_item_ids: list[UUID] = []
        for line in data.items:
            clean_note = (line.notes or "").strip()
            key = (line.menu_item_id, clean_note)
            if line.menu_item_id not in unique_item_ids:
                unique_item_ids.append(line.menu_item_id)
            merged_quantities[key] = merged_quantities.get(key, 0) + line.quantity

        menu_items = await self.repo.get_menu_items_by_ids(unique_item_ids)
        items_map = {item.id: item for item in menu_items}

        active_categories = {c.id for c in await self.repo.list_categories(active_only=True)}

        order_items: list[CafeOrderItem] = []
        subtotal_toman = 0
        for (req_item_id, clean_note), qty in merged_quantities.items():
            db_item = items_map.get(req_item_id)
            if not db_item or not db_item.is_active or db_item.category_id not in active_categories:
                raise BadRequestError("یکی از آیتم‌های انتخابی در منو فعال نیست")
            if not db_item.is_available:
                raise BadRequestError(f"آیتم «{db_item.name}» در حال حاضر ناموجود است")

            snapshot_name = f"{db_item.name} ({clean_note})" if clean_note else db_item.name
            if len(snapshot_name) > 140:
                snapshot_name = snapshot_name[:137] + "..."

            line_total = db_item.price_toman * qty
            subtotal_toman += line_total
            order_items.append(
                CafeOrderItem(
                    menu_item_id=db_item.id,
                    item_name_snapshot=snapshot_name,
                    unit_price_toman=db_item.price_toman,
                    quantity=qty,
                    line_total_toman=line_total,
                )
            )

        norm_phone = _normalize_iran_phone(data.customer_phone)
        if data.customer_phone and data.customer_phone.strip() and not norm_phone:
            raise BadRequestError("شماره موبایل واردشده معتبر نیست (مثال: 09123456789)")

        discount_obj: CafeDiscountCode | None = None
        discount_toman = 0
        applied_code_label: str | None = None
        loyalty_account_to_redeem: CafeLoyaltyAccount | None = None

        if data.redeem_loyalty:
            if not norm_phone:
                raise BadRequestError("برای استفاده از هدیه وفاداری شماره موبایل خود را وارد کنید")
            loyalty_acc = await self.repo.get_loyalty_by_phone(norm_phone)
            if not loyalty_acc or loyalty_acc.available_rewards <= 0:
                raise BadRequestError("هدیه وفاداری فعالی برای این شماره موبایل وجود ندارد")
            loyalty_account_to_redeem = loyalty_acc
            discount_toman = min(subtotal_toman, LOYALTY_REWARD_TOMAN)
            applied_code_label = "LOYALTY-GIFT"
        elif data.discount_code and data.discount_code.strip():
            discount_obj, discount_toman = await self._resolve_valid_discount(
                data.discount_code,
                subtotal_toman,
            )
            applied_code_label = discount_obj.code

        total_toman = max(0, subtotal_toman - discount_toman)
        if total_toman == 0:
            initial_pay_status = OrderPaymentStatus.PAID
        elif data.payment_method == OrderPaymentMethod.ONLINE:
            initial_pay_status = OrderPaymentStatus.PENDING
        else:
            initial_pay_status = OrderPaymentStatus.UNPAID

        order = CafeOrder(
            order_number=_generate_order_number(),
            reorder_token=generate_reorder_token(),
            table_id=table.id,
            table_name_snapshot=table.name,
            user_id=user_id,
            customer_name=data.customer_name.strip() if data.customer_name else None,
            customer_phone=norm_phone,
            status=OrderStatus.PLACED,
            payment_method=data.payment_method,
            payment_status=initial_pay_status,
            subtotal_toman=subtotal_toman,
            discount_code=applied_code_label,
            discount_toman=discount_toman,
            total_toman=total_toman,
            reordered_from_id=reordered_from_id,
            items=order_items,
        )
        saved_order = await self.repo.create_order(order)

        if loyalty_account_to_redeem is not None:
            loyalty_account_to_redeem.available_rewards -= 1
            await self.repo.save_loyalty(loyalty_account_to_redeem)

        if discount_obj is not None:
            discount_obj.used_count += 1
            await self.repo.save_discount(discount_obj)

        if saved_order.payment_status == OrderPaymentStatus.PAID:
            await self._award_loyalty_if_eligible(saved_order)
            saved_order = await self.repo.save_order(saved_order)

        payment_url: str | None = None
        if data.payment_method == OrderPaymentMethod.ONLINE and total_toman > 0:
            payer_id = user_id or GUEST_PAYMENT_USER_ID
            tx, pay_url = await self.payment_service.initiate_payment(
                user_id=payer_id,
                data=PaymentInitiateRequest(
                    amount_toman=total_toman,
                    description=f"سفارش {saved_order.order_number} - {table.name}",
                    idempotency_key=f"cafe-order-{saved_order.id}",
                    reference_type="cafe_order",
                    reference_id=str(saved_order.id),
                    callback_url=data.callback_url,
                ),
            )
            saved_order.payment_transaction_id = tx.id
            saved_order.payment_authority = tx.authority
            saved_order = await self.repo.save_order(saved_order)
            payment_url = pay_url

        eta = await self._compute_estimated_prep_minutes(saved_order)
        return self._to_order_out(
            saved_order,
            payment_url=payment_url,
            include_reorder_token=True,
            estimated_prep_minutes=eta,
        )

    async def verify_order_payment(
        self,
        order_id: UUID,
        authority: str,
        callback_status: str,
    ) -> OrderOut:
        order = await self.repo.get_order_by_id(order_id)
        if not order:
            raise NotFoundError("سفارش یافت نشد")
        if order.payment_method != OrderPaymentMethod.ONLINE or not order.payment_authority:
            raise BadRequestError("این سفارش دارای تراکنش پرداخت آنلاین نیست")
        if order.payment_authority != authority:
            raise BadRequestError("شناسه پرداخت با این سفارش مطابقت ندارد")

        payer_id = order.user_id or GUEST_PAYMENT_USER_ID
        tx = await self.payment_service.verify_payment(
            user_id=payer_id,
            authority=authority,
            callback_status=callback_status,
        )
        if tx.status == PaymentStatus.PAID:
            order.payment_status = OrderPaymentStatus.PAID
            await self._award_loyalty_if_eligible(order)
        elif tx.status == PaymentStatus.FAILED:
            order.payment_status = OrderPaymentStatus.FAILED

        saved = await self.repo.save_order(order)
        eta = await self._compute_estimated_prep_minutes(saved)
        fb = await self.repo.get_feedback_by_order_id(saved.id)
        return self._to_order_out(
            saved,
            include_reorder_token=False,
            estimated_prep_minutes=eta,
            has_feedback=fb is not None,
        )

    async def reorder_previous(
        self,
        source_order_id: UUID,
        data: ReorderRequest,
        user_id: UUID | None = None,
    ) -> OrderOut:
        source = await self.repo.get_order_by_id(source_order_id)
        if not source:
            raise NotFoundError("سفارش قبلی یافت نشد")

        authorized_by_user = user_id is not None and source.user_id == user_id
        authorized_by_token = bool(
            data.reorder_token
            and hmac.compare_digest(data.reorder_token.strip(), source.reorder_token)
        )
        if not (authorized_by_user or authorized_by_token):
            raise ForbiddenError("دسترسی برای تکرار این سفارش مجاز نیست")

        if data.qr_token:
            target_qr_token = data.qr_token.strip()
        else:
            orig_table = await self.repo.get_table_by_id(source.table_id)
            if not orig_table or not orig_table.is_active:
                raise BadRequestError("میز قبلی دیگر فعال نیست؛ لطفاً QR میز فعلی را اسکن کنید")
            target_qr_token = orig_table.qr_token

        lines: list[OrderLineInput] = []
        for item in source.items:
            if item.menu_item_id is None:
                raise BadRequestError(
                    f"آیتم «{item.item_name_snapshot}» دیگر در منو وجود ندارد"
                )
            lines.append(OrderLineInput(menu_item_id=item.menu_item_id, quantity=item.quantity))

        if not lines:
            raise BadRequestError("هیچ آیتم قابل تکراری در سفارش قبلی یافت نشد")

        return await self.place_table_order(
            data=PlaceTableOrderRequest(
                qr_token=target_qr_token,
                items=lines,
                payment_method=data.payment_method,
                discount_code=data.discount_code,
                customer_name=source.customer_name,
                customer_phone=source.customer_phone,
                callback_url=data.callback_url,
            ),
            user_id=user_id or source.user_id,
            reordered_from_id=source.id,
        )

    async def get_public_order_status(self, order_id: UUID) -> OrderOut:
        order = await self.repo.get_order_by_id(order_id)
        if not order:
            raise NotFoundError("سفارش یافت نشد")
        eta = await self._compute_estimated_prep_minutes(order)
        fb = await self.repo.get_feedback_by_order_id(order.id)
        return self._to_order_out(
            order,
            include_reorder_token=False,
            estimated_prep_minutes=eta,
            has_feedback=fb is not None,
        )

    async def list_customer_orders(
        self,
        user_id: UUID,
        limit: int = 20,
        offset: int = 0,
    ) -> list[OrderOut]:
        orders, _ = await self.repo.list_orders(user_id=user_id, limit=limit, offset=offset)
        return [self._to_order_out(o, include_reorder_token=True) for o in orders]

    # Barista Live Queue & Admin Order Operations
    async def get_barista_queue(self) -> list[OrderOut]:
        orders = await self.repo.list_barista_queue()
        return [self._to_order_out(o) for o in orders]

    async def list_admin_orders(
        self,
        status: OrderStatus | None = None,
        table_id: UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[OrderOut], int]:
        orders, total = await self.repo.list_orders(
            status=status,
            table_id=table_id,
            limit=limit,
            offset=offset,
        )
        return [self._to_order_out(o) for o in orders], total

    async def update_order_status(self, order_id: UUID, new_status: OrderStatus) -> OrderOut:
        order = await self.repo.get_order_by_id(order_id)
        if not order:
            raise NotFoundError("سفارش یافت نشد")
        if order.status == new_status:
            return self._to_order_out(order)
        allowed = ALLOWED_STATUS_TRANSITIONS.get(order.status, set())
        if new_status not in allowed:
            raise BadRequestError(
                f"تغییر وضعیت از «{order.status.value}» به «{new_status.value}» مجاز نیست"
            )
        order.status = new_status
        saved = await self.repo.save_order(order)
        return self._to_order_out(saved)

    async def mark_order_paid(self, order_id: UUID) -> OrderOut:
        order = await self.repo.get_order_by_id(order_id)
        if not order:
            raise NotFoundError("سفارش یافت نشد")
        if order.status == OrderStatus.CANCELLED:
            raise BadRequestError("امکان تایید پرداخت برای سفارش لغوشده وجود ندارد")
        order.payment_status = OrderPaymentStatus.PAID
        await self._award_loyalty_if_eligible(order)
        saved = await self.repo.save_order(order)
        return self._to_order_out(saved)

    # Waiter Call, Phone-Only Loyalty & 3-Second Feedback
    async def create_waiter_call(self, data: WaiterCallCreateRequest) -> WaiterCallOut:
        table = await self.repo.get_table_by_qr_token(data.qr_token.strip())
        if not table or not table.is_active:
            raise NotFoundError("میز انتخاب‌شده معتبر یا فعال نیست")
        existing = await self.repo.find_open_waiter_call(table.id, data.reason)
        if existing is not None:
            return WaiterCallOut.model_validate(existing)
        call = CafeWaiterCall(
            table_id=table.id,
            table_name_snapshot=table.name,
            reason=data.reason,
            acknowledged=False,
        )
        saved = await self.repo.create_waiter_call(call)
        return WaiterCallOut.model_validate(saved)

    async def list_open_waiter_calls(self) -> list[WaiterCallOut]:
        calls = await self.repo.list_open_waiter_calls()
        return [WaiterCallOut.model_validate(c) for c in calls]

    async def acknowledge_waiter_call(self, call_id: UUID) -> WaiterCallOut:
        call = await self.repo.get_waiter_call_by_id(call_id)
        if not call:
            raise NotFoundError("درخواست سالن‌دار یافت نشد")
        call.acknowledged = True
        saved = await self.repo.save_waiter_call(call)
        return WaiterCallOut.model_validate(saved)

    async def get_loyalty_status(self, raw_phone: str) -> LoyaltyStatusOut:
        norm_phone = _normalize_iran_phone(raw_phone)
        if not norm_phone:
            raise BadRequestError("شماره موبایل معتبر نیست")
        account = await self.repo.get_loyalty_by_phone(norm_phone)
        if account is None:
            return LoyaltyStatusOut(
                phone=norm_phone,
                stamps_count=0,
                stamps_target=LOYALTY_TARGET_STAMPS,
                available_rewards=0,
                reward_value_toman=LOYALTY_REWARD_TOMAN,
                total_paid_orders=0,
            )
        return LoyaltyStatusOut(
            phone=account.phone,
            stamps_count=account.stamps_count,
            stamps_target=LOYALTY_TARGET_STAMPS,
            available_rewards=account.available_rewards,
            reward_value_toman=LOYALTY_REWARD_TOMAN,
            total_paid_orders=account.total_paid_orders,
        )

    async def submit_order_feedback(
        self,
        order_id: UUID,
        data: OrderFeedbackCreateRequest,
    ) -> OrderFeedbackOut:
        order = await self.repo.get_order_by_id(order_id)
        if not order:
            raise NotFoundError("سفارش یافت نشد")
        if order.status != OrderStatus.DELIVERED:
            raise BadRequestError("ثبت نظر پس از تحویل سفارش فعال می‌شود")
        existing = await self.repo.get_feedback_by_order_id(order.id)
        if existing is not None:
            raise ConflictError("نظر شما قبلاً برای این سفارش ثبت شده است")
        fb = CafeOrderFeedback(
            order_id=order.id,
            table_name_snapshot=order.table_name_snapshot,
            order_number_snapshot=order.order_number,
            rating=data.rating,
            comment=data.comment.strip() if data.comment and data.comment.strip() else None,
        )
        saved = await self.repo.create_feedback(fb)
        out = OrderFeedbackOut.model_validate(saved)
        out.customer_name = order.customer_name
        out.customer_phone = order.customer_phone
        return out

    async def list_recent_feedbacks(self, limit: int = 30) -> list[OrderFeedbackOut]:
        rows = await self.repo.list_recent_feedbacks(limit=limit)
        results: list[OrderFeedbackOut] = []
        for r in rows:
            out = OrderFeedbackOut.model_validate(r)
            order = await self.repo.get_order_by_id(r.order_id)
            if order is not None:
                out.customer_name = order.customer_name
                out.customer_phone = order.customer_phone
            results.append(out)
        return results

    async def toggle_feedback_resolved(self, feedback_id: UUID) -> OrderFeedbackOut:
        fb = await self.repo.get_feedback_by_id(feedback_id)
        if not fb:
            raise NotFoundError("نظر یافت نشد")
        fb.resolved = not fb.resolved
        saved = await self.repo.save_feedback(fb)
        out = OrderFeedbackOut.model_validate(saved)
        order = await self.repo.get_order_by_id(saved.order_id)
        if order is not None:
            out.customer_name = order.customer_name
            out.customer_phone = order.customer_phone
        return out

    # Daily & Multi-Day Sales Summary + Top Selling Items
    async def get_sales_summary(self, days: int = 1) -> CafeSalesSummaryOut:
        now_utc = datetime.now(UTC)
        if days == 1:
            tehran_now = now_utc.astimezone(TEHRAN_TZ)
            start_of_day_tehran = tehran_now.replace(hour=0, minute=0, second=0, microsecond=0)
            since_utc = start_of_day_tehran.astimezone(UTC)
        else:
            since_utc = now_utc - timedelta(days=days)

        orders = await self.repo.list_orders_since(since_utc)
        queue_orders = await self.repo.list_barista_queue()

        paid_orders = [
            o
            for o in orders
            if o.payment_status == OrderPaymentStatus.PAID and o.status != OrderStatus.CANCELLED
        ]
        cancelled_count = sum(1 for o in orders if o.status == OrderStatus.CANCELLED)

        gross_revenue = sum(o.total_toman for o in paid_orders)
        online_revenue = sum(
            o.total_toman for o in paid_orders if o.payment_method == OrderPaymentMethod.ONLINE
        )
        table_revenue = sum(
            o.total_toman
            for o in paid_orders
            if o.payment_method == OrderPaymentMethod.PAY_AT_TABLE
        )
        total_discounts = sum(o.discount_toman for o in paid_orders)

        item_stats: dict[str, _SoldItemBucket] = {}
        for o in paid_orders:
            for line in o.items:
                key = (
                    str(line.menu_item_id)
                    if line.menu_item_id
                    else f"name:{line.item_name_snapshot}"
                )
                bucket = item_stats.setdefault(
                    key,
                    _SoldItemBucket(
                        menu_item_id=line.menu_item_id,
                        name=line.item_name_snapshot,
                    ),
                )
                bucket.qty += line.quantity
                bucket.revenue += line.line_total_toman

        top_items = [
            TopSellingItemOut(
                menu_item_id=b.menu_item_id,
                name=b.name,
                quantity_sold=b.qty,
                revenue_toman=b.revenue,
            )
            for b in item_stats.values()
        ]
        top_items.sort(key=lambda item: (-item.quantity_sold, -item.revenue_toman))

        active_table_ids = {o.table_id for o in queue_orders}

        return CafeSalesSummaryOut(
            days=days,
            total_orders=len(orders),
            paid_orders=len(paid_orders),
            cancelled_orders=cancelled_count,
            active_queue_orders=len(queue_orders),
            active_tables_count=len(active_table_ids),
            gross_revenue_toman=gross_revenue,
            online_revenue_toman=online_revenue,
            pay_at_table_revenue_toman=table_revenue,
            total_discount_given_toman=total_discounts,
            top_selling_items=top_items[:10],
        )
