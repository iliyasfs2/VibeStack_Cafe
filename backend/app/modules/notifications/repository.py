from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.notifications.models import NotificationLog, NotificationStatus


class NotificationRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, log: NotificationLog) -> NotificationLog:
        self.db.add(log)
        await self.db.flush()
        await self.db.refresh(log)
        return log

    async def list_logs(
        self,
        limit: int,
        offset: int,
        status: NotificationStatus | None = None,
    ) -> tuple[list[NotificationLog], int]:
        filters = []
        if status is not None:
            filters.append(NotificationLog.status == status)

        count_stmt = select(func.count(NotificationLog.id)).where(*filters)
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar_one()

        list_stmt = (
            select(NotificationLog)
            .where(*filters)
            .order_by(NotificationLog.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        logs_result = await self.db.execute(list_stmt)
        return list(logs_result.scalars().all()), total

    async def count_failed(self) -> int:
        stmt = select(func.count(NotificationLog.id)).where(
            NotificationLog.status == NotificationStatus.FAILED
        )
        result = await self.db.execute(stmt)
        return result.scalar_one()
