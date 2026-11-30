from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.settings_cms.models import ContentBlock, SiteConfig


class SettingsCMSRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_site_config(self) -> SiteConfig | None:
        stmt = select(SiteConfig).where(SiteConfig.config_key == "default")
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_default_site_config(self) -> SiteConfig:
        config = SiteConfig(config_key="default")
        self.db.add(config)
        await self.db.flush()
        await self.db.refresh(config)
        return config

    async def save_site_config(self, config: SiteConfig) -> SiteConfig:
        await self.db.flush()
        await self.db.refresh(config)
        return config

    async def list_blocks(
        self,
        section_key: str | None = None,
        active_only: bool = True,
    ) -> list[ContentBlock]:
        stmt = select(ContentBlock)
        if section_key:
            stmt = stmt.where(ContentBlock.section_key == section_key)
        if active_only:
            stmt = stmt.where(ContentBlock.is_active.is_(True))
        stmt = stmt.order_by(ContentBlock.sort_order.asc(), ContentBlock.created_at.desc())
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_block_by_id(self, block_id: UUID) -> ContentBlock | None:
        stmt = select(ContentBlock).where(ContentBlock.id == block_id)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_block(self, block: ContentBlock) -> ContentBlock:
        self.db.add(block)
        await self.db.flush()
        await self.db.refresh(block)
        return block

    async def save_block(self, block: ContentBlock) -> ContentBlock:
        await self.db.flush()
        await self.db.refresh(block)
        return block

    async def delete_block(self, block: ContentBlock) -> None:
        await self.db.delete(block)
        await self.db.flush()
