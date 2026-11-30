from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.payments.models import PaymentStatus, PaymentTransaction


class PaymentRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, transaction: PaymentTransaction) -> PaymentTransaction:
        self.db.add(transaction)
        await self.db.flush()
        await self.db.refresh(transaction)
        return transaction

    async def save(self, transaction: PaymentTransaction) -> PaymentTransaction:
        await self.db.flush()
        await self.db.refresh(transaction)
        return transaction

    async def get_by_idempotency_key(self, key: str) -> PaymentTransaction | None:
        stmt = select(PaymentTransaction).where(PaymentTransaction.idempotency_key == key)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_authority(self, authority: str) -> PaymentTransaction | None:
        stmt = select(PaymentTransaction).where(PaymentTransaction.authority == authority)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_transactions(
        self,
        limit: int,
        offset: int,
        user_id: UUID | None = None,
        status: PaymentStatus | None = None,
    ) -> tuple[list[PaymentTransaction], int]:
        filters = []
        if user_id is not None:
            filters.append(PaymentTransaction.user_id == user_id)
        if status is not None:
            filters.append(PaymentTransaction.status == status)

        count_stmt = select(func.count(PaymentTransaction.id)).where(*filters)
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar_one()

        list_stmt = (
            select(PaymentTransaction)
            .where(*filters)
            .order_by(PaymentTransaction.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        tx_result = await self.db.execute(list_stmt)
        return list(tx_result.scalars().all()), total
