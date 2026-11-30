from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import AuthenticatedUser, require_roles
from app.core.enums import UserRole
from app.core.redis import get_redis
from app.modules.settings_cms.repository import SettingsCMSRepository
from app.modules.settings_cms.schemas import (
    ContentBlockCreateRequest,
    ContentBlockOut,
    ContentBlockUpdateRequest,
    SiteConfigOut,
    SiteConfigUpdateRequest,
)
from app.modules.settings_cms.service import SettingsCMSService

router = APIRouter(prefix="/site", tags=["Site Settings & CMS"])
admin_router = APIRouter(prefix="/admin/site", tags=["Admin - Site Settings & CMS"])


def get_settings_cms_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> SettingsCMSService:
    return SettingsCMSService(repo=SettingsCMSRepository(db), redis=redis)


@router.get("/config", response_model=SiteConfigOut)
async def get_site_config(
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
) -> SiteConfigOut:
    return await service.get_site_config()


@router.get("/blocks", response_model=list[ContentBlockOut])
async def list_public_blocks(
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
    section: Annotated[str | None, Query(max_length=60)] = None,
) -> list[ContentBlockOut]:
    blocks = await service.list_public_blocks(section_key=section)
    return [ContentBlockOut.model_validate(b) for b in blocks]


@admin_router.put("/config", response_model=SiteConfigOut)
async def update_site_config(
    data: SiteConfigUpdateRequest,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
) -> SiteConfigOut:
    return await service.update_site_config(data)


@admin_router.get("/blocks", response_model=list[ContentBlockOut])
async def list_admin_blocks(
    _staff: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN, UserRole.STAFF))],
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
    section: Annotated[str | None, Query(max_length=60)] = None,
) -> list[ContentBlockOut]:
    blocks = await service.list_admin_blocks(section_key=section)
    return [ContentBlockOut.model_validate(b) for b in blocks]


@admin_router.post(
    "/blocks",
    response_model=ContentBlockOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_block(
    data: ContentBlockCreateRequest,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
) -> ContentBlockOut:
    block = await service.create_block(data)
    return ContentBlockOut.model_validate(block)


@admin_router.patch("/blocks/{block_id}", response_model=ContentBlockOut)
async def update_block(
    block_id: UUID,
    data: ContentBlockUpdateRequest,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
) -> ContentBlockOut:
    block = await service.update_block(block_id, data)
    return ContentBlockOut.model_validate(block)


@admin_router.delete("/blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_block(
    block_id: UUID,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[SettingsCMSService, Depends(get_settings_cms_service)],
) -> None:
    await service.delete_block(block_id)
