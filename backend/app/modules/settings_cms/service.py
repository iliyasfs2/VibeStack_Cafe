import re
from uuid import UUID

from redis.asyncio import Redis

from app.core.exceptions import NotFoundError
from app.modules.settings_cms.models import ContentBlock
from app.modules.settings_cms.repository import SettingsCMSRepository
from app.modules.settings_cms.schemas import (
    ContentBlockCreateRequest,
    ContentBlockUpdateRequest,
    SiteConfigOut,
    SiteConfigUpdateRequest,
)

SITE_CONFIG_CACHE_KEY = "settings_cms:site_config"
SITE_CONFIG_CACHE_TTL = 3600


def _extract_coords_from_map_url(map_url: str) -> tuple[str, str] | None:
    pin_match = re.search(r"!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)", map_url)
    if pin_match:
        return pin_match.group(1), pin_match.group(2)
    at_match = re.search(r"@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)", map_url)
    if at_match:
        return at_match.group(1), at_match.group(2)
    pair_match = re.search(r"(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)", map_url)
    if pair_match:
        return pair_match.group(1), pair_match.group(2)
    return None


class SettingsCMSService:
    def __init__(self, repo: SettingsCMSRepository, redis: Redis) -> None:
        self.repo = repo
        self.redis = redis

    async def get_site_config(self) -> SiteConfigOut:
        cached = await self.redis.get(SITE_CONFIG_CACHE_KEY)
        if cached:
            return SiteConfigOut.model_validate_json(cached)

        config = await self.repo.get_site_config()
        if not config:
            config = await self.repo.create_default_site_config()

        config_out = SiteConfigOut.model_validate(config)
        await self.redis.set(
            SITE_CONFIG_CACHE_KEY,
            config_out.model_dump_json(),
            ex=SITE_CONFIG_CACHE_TTL,
        )
        return config_out

    async def update_site_config(self, data: SiteConfigUpdateRequest) -> SiteConfigOut:
        config = await self.repo.get_site_config()
        if not config:
            config = await self.repo.create_default_site_config()

        payload = data.model_dump()
        extra = dict(payload.get("extra") or {})
        raw_map_url = str(extra.get("map_url") or "").strip()
        if raw_map_url:
            extracted = _extract_coords_from_map_url(raw_map_url)
            if extracted:
                extra["latitude"], extra["longitude"] = extracted
        else:
            extra.pop("latitude", None)
            extra.pop("longitude", None)
        payload["extra"] = extra

        for field, value in payload.items():
            setattr(config, field, value)

        saved = await self.repo.save_site_config(config)
        await self.redis.delete(SITE_CONFIG_CACHE_KEY)
        return SiteConfigOut.model_validate(saved)

    async def list_public_blocks(self, section_key: str | None = None) -> list[ContentBlock]:
        return await self.repo.list_blocks(section_key=section_key, active_only=True)

    async def list_admin_blocks(self, section_key: str | None = None) -> list[ContentBlock]:
        return await self.repo.list_blocks(section_key=section_key, active_only=False)

    async def create_block(self, data: ContentBlockCreateRequest) -> ContentBlock:
        block = ContentBlock(**data.model_dump())
        return await self.repo.create_block(block)

    async def update_block(
        self,
        block_id: UUID,
        data: ContentBlockUpdateRequest,
    ) -> ContentBlock:
        block = await self.repo.get_block_by_id(block_id)
        if not block:
            raise NotFoundError("Content block not found")

        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(block, field, value)

        return await self.repo.save_block(block)

    async def delete_block(self, block_id: UUID) -> None:
        block = await self.repo.get_block_by_id(block_id)
        if not block:
            raise NotFoundError("Content block not found")
        await self.repo.delete_block(block)
