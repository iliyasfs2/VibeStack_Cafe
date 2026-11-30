from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.cafe.models import (
    CafeCategory,
    CafeDiscountCode,
    CafeLoyaltyAccount,
    CafeMenuItem,
    CafeOrder,
    CafeOrderFeedback,
    CafeSettings,
    CafeTable,
    CafeWaiterCall,
    OrderStatus,
    WaiterCallReason,
)


class CafeRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_or_create_settings(self) -> CafeSettings:
        stmt = select(CafeSettings).where(CafeSettings.id == 1)
        result = await self.db.execute(stmt)
        cfg = result.scalar_one_or_none()
        if cfg is None:
            cfg = CafeSettings(id=1, is_accepting_orders=True)
            self.db.add(cfg)
            await self.db.flush()
            await self.db.refresh(cfg)
        return cfg

    async def save_settings(self, cfg: CafeSettings) -> CafeSettings:
        self.db.add(cfg)
        await self.db.flush()
        await self.db.refresh(cfg)
        return cfg

    # Categories
    async def list_categories(self, active_only: bool = False) -> list[CafeCategory]:
        stmt = select(CafeCategory)
        if active_only:
            stmt = stmt.where(CafeCategory.is_active.is_(True))
        stmt = stmt.order_by(CafeCategory.sort_order.asc(), CafeCategory.created_at.asc())
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_category_by_id(self, category_id: UUID) -> CafeCategory | None:
        stmt = select(CafeCategory).where(CafeCategory.id == category_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_category_by_slug(self, slug: str) -> CafeCategory | None:
        stmt = select(CafeCategory).where(CafeCategory.slug == slug)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_category(self, category: CafeCategory) -> CafeCategory:
        self.db.add(category)
        await self.db.flush()
        await self.db.refresh(category)
        return category

    async def save_category(self, category: CafeCategory) -> CafeCategory:
        self.db.add(category)
        await self.db.flush()
        await self.db.refresh(category)
        return category

    async def delete_category(self, category: CafeCategory) -> None:
        await self.db.delete(category)
        await self.db.flush()

    # Menu Items
    async def list_menu_items(
        self,
        category_id: UUID | None = None,
        active_only: bool = False,
    ) -> list[CafeMenuItem]:
        stmt = select(CafeMenuItem)
        if category_id is not None:
            stmt = stmt.where(CafeMenuItem.category_id == category_id)
        if active_only:
            stmt = stmt.where(CafeMenuItem.is_active.is_(True))
        stmt = stmt.order_by(CafeMenuItem.sort_order.asc(), CafeMenuItem.created_at.asc())
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_menu_item_by_id(self, item_id: UUID) -> CafeMenuItem | None:
        stmt = select(CafeMenuItem).where(CafeMenuItem.id == item_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_menu_items_by_ids(self, item_ids: Sequence[UUID]) -> list[CafeMenuItem]:
        if not item_ids:
            return []
        stmt = select(CafeMenuItem).where(CafeMenuItem.id.in_(item_ids))
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def create_menu_item(self, item: CafeMenuItem) -> CafeMenuItem:
        self.db.add(item)
        await self.db.flush()
        await self.db.refresh(item)
        return item

    async def save_menu_item(self, item: CafeMenuItem) -> CafeMenuItem:
        self.db.add(item)
        await self.db.flush()
        await self.db.refresh(item)
        return item

    async def delete_menu_item(self, item: CafeMenuItem) -> None:
        await self.db.delete(item)
        await self.db.flush()

    # Tables
    async def list_tables(self, active_only: bool = False) -> list[CafeTable]:
        stmt = select(CafeTable)
        if active_only:
            stmt = stmt.where(CafeTable.is_active.is_(True))
        stmt = stmt.order_by(CafeTable.created_at.asc())
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_table_by_id(self, table_id: UUID) -> CafeTable | None:
        stmt = select(CafeTable).where(CafeTable.id == table_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_table_by_code(self, code: str) -> CafeTable | None:
        stmt = select(CafeTable).where(CafeTable.code == code)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_table_by_qr_token(self, qr_token: str) -> CafeTable | None:
        stmt = select(CafeTable).where(CafeTable.qr_token == qr_token)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_table(self, table: CafeTable) -> CafeTable:
        self.db.add(table)
        await self.db.flush()
        await self.db.refresh(table)
        return table

    async def save_table(self, table: CafeTable) -> CafeTable:
        self.db.add(table)
        await self.db.flush()
        await self.db.refresh(table)
        return table

    async def delete_table(self, table: CafeTable) -> None:
        await self.db.delete(table)
        await self.db.flush()

    async def count_table_orders(self, table_id: UUID, open_only: bool = False) -> int:
        stmt = select(func.count(CafeOrder.id)).where(CafeOrder.table_id == table_id)
        if open_only:
            stmt = stmt.where(
                CafeOrder.status.in_(
                    [OrderStatus.PLACED, OrderStatus.PREPARING, OrderStatus.READY]
                )
            )
        result = await self.db.execute(stmt)
        return int(result.scalar_one() or 0)

    # Discounts
    async def list_discounts(self) -> list[CafeDiscountCode]:
        stmt = select(CafeDiscountCode).order_by(CafeDiscountCode.created_at.desc())
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_discount_by_id(self, discount_id: UUID) -> CafeDiscountCode | None:
        stmt = select(CafeDiscountCode).where(CafeDiscountCode.id == discount_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_discount_by_code(self, code: str) -> CafeDiscountCode | None:
        stmt = select(CafeDiscountCode).where(CafeDiscountCode.code == code.strip().upper())
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_discount(self, discount: CafeDiscountCode) -> CafeDiscountCode:
        self.db.add(discount)
        await self.db.flush()
        await self.db.refresh(discount)
        return discount

    async def save_discount(self, discount: CafeDiscountCode) -> CafeDiscountCode:
        self.db.add(discount)
        await self.db.flush()
        await self.db.refresh(discount)
        return discount

    async def delete_discount(self, discount: CafeDiscountCode) -> None:
        await self.db.delete(discount)
        await self.db.flush()

    # Orders
    async def create_order(self, order: CafeOrder) -> CafeOrder:
        self.db.add(order)
        await self.db.flush()
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.id == order.id)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one()

    async def save_order(self, order: CafeOrder) -> CafeOrder:
        self.db.add(order)
        await self.db.flush()
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.id == order.id)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one()

    async def get_order_by_id(self, order_id: UUID) -> CafeOrder | None:
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.id == order_id)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_order_by_authority(self, authority: str) -> CafeOrder | None:
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.payment_authority == authority)
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_barista_queue(self) -> list[CafeOrder]:
        active_statuses = (OrderStatus.PLACED, OrderStatus.PREPARING, OrderStatus.READY)
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.status.in_(active_statuses))
            .order_by(CafeOrder.created_at.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_orders(
        self,
        status: OrderStatus | None = None,
        table_id: UUID | None = None,
        user_id: UUID | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[CafeOrder], int]:
        filters = []
        if status is not None:
            filters.append(CafeOrder.status == status)
        if table_id is not None:
            filters.append(CafeOrder.table_id == table_id)
        if user_id is not None:
            filters.append(CafeOrder.user_id == user_id)

        count_stmt = select(func.count(CafeOrder.id)).where(*filters)
        total = int((await self.db.execute(count_stmt)).scalar_one())

        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(*filters)
            .order_by(CafeOrder.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all()), total

    async def list_orders_since(self, since: datetime) -> list[CafeOrder]:
        stmt = (
            select(CafeOrder)
            .options(selectinload(CafeOrder.items))
            .where(CafeOrder.created_at >= since)
            .order_by(CafeOrder.created_at.desc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    # Waiter Calls
    async def find_open_waiter_call(
        self,
        table_id: UUID,
        reason: WaiterCallReason,
    ) -> CafeWaiterCall | None:
        stmt = select(CafeWaiterCall).where(
            CafeWaiterCall.table_id == table_id,
            CafeWaiterCall.reason == reason,
            CafeWaiterCall.acknowledged.is_(False),
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_waiter_call(self, call: CafeWaiterCall) -> CafeWaiterCall:
        self.db.add(call)
        await self.db.flush()
        await self.db.refresh(call)
        return call

    async def get_waiter_call_by_id(self, call_id: UUID) -> CafeWaiterCall | None:
        stmt = select(CafeWaiterCall).where(CafeWaiterCall.id == call_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_open_waiter_calls(self) -> list[CafeWaiterCall]:
        stmt = (
            select(CafeWaiterCall)
            .where(CafeWaiterCall.acknowledged.is_(False))
            .order_by(CafeWaiterCall.created_at.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def save_waiter_call(self, call: CafeWaiterCall) -> CafeWaiterCall:
        self.db.add(call)
        await self.db.flush()
        await self.db.refresh(call)
        return call

    # Loyalty Accounts
    async def get_loyalty_by_phone(self, phone: str) -> CafeLoyaltyAccount | None:
        stmt = select(CafeLoyaltyAccount).where(CafeLoyaltyAccount.phone == phone)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def save_loyalty(self, account: CafeLoyaltyAccount) -> CafeLoyaltyAccount:
        self.db.add(account)
        await self.db.flush()
        await self.db.refresh(account)
        return account

    # Order Feedback
    async def get_feedback_by_order_id(self, order_id: UUID) -> CafeOrderFeedback | None:
        stmt = select(CafeOrderFeedback).where(CafeOrderFeedback.order_id == order_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_feedback_by_id(self, feedback_id: UUID) -> CafeOrderFeedback | None:
        stmt = select(CafeOrderFeedback).where(CafeOrderFeedback.id == feedback_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def save_feedback(self, feedback: CafeOrderFeedback) -> CafeOrderFeedback:
        self.db.add(feedback)
        await self.db.flush()
        await self.db.refresh(feedback)
        return feedback

    async def create_feedback(self, feedback: CafeOrderFeedback) -> CafeOrderFeedback:
        self.db.add(feedback)
        await self.db.flush()
        await self.db.refresh(feedback)
        return feedback

    async def list_recent_feedbacks(self, limit: int = 30) -> list[CafeOrderFeedback]:
        stmt = select(CafeOrderFeedback).order_by(CafeOrderFeedback.created_at.desc()).limit(limit)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())
