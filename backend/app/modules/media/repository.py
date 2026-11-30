from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.media.models import MediaFile


class MediaRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, media: MediaFile) -> MediaFile:
        self.db.add(media)
        await self.db.flush()
        await self.db.refresh(media)
        return media

    async def get_by_id(self, media_id: UUID) -> MediaFile | None:
        stmt = select(MediaFile).where(MediaFile.id == media_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_files(self, limit: int, offset: int) -> tuple[list[MediaFile], int]:
        count_stmt = select(func.count(MediaFile.id))
        total_result = await self.db.execute(count_stmt)
        total = total_result.scalar_one()

        list_stmt = (
            select(MediaFile).order_by(MediaFile.created_at.desc()).limit(limit).offset(offset)
        )
        files_result = await self.db.execute(list_stmt)
        return list(files_result.scalars().all()), total

    async def delete(self, media: MediaFile) -> None:
        await self.db.delete(media)
        await self.db.flush()
