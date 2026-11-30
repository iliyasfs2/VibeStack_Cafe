from pathlib import Path
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import AuthenticatedUser, require_roles
from app.core.enums import UserRole
from app.core.exceptions import BadRequestError
from app.modules.media.repository import MediaRepository
from app.modules.media.schemas import MediaFileOut, MediaListResponse
from app.modules.media.service import MediaService
from app.modules.media.storage import LocalMediaStorage

admin_router = APIRouter(prefix="/admin/media", tags=["Admin - Media"])


def get_media_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MediaService:
    storage = LocalMediaStorage(
        base_dir=Path(settings.MEDIA_DIR),
        url_prefix=settings.MEDIA_URL_PREFIX,
    )
    return MediaService(repo=MediaRepository(db), storage=storage, settings=settings)


@admin_router.post(
    "",
    response_model=MediaFileOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_media(
    file: Annotated[UploadFile, File(...)],
    current_user: Annotated[
        AuthenticatedUser,
        Depends(require_roles(UserRole.ADMIN, UserRole.STAFF)),
    ],
    service: Annotated[MediaService, Depends(get_media_service)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MediaFileOut:
    raw_bytes = await file.read(settings.MEDIA_MAX_BYTES + 1)
    if len(raw_bytes) > settings.MEDIA_MAX_BYTES:
        raise BadRequestError("File exceeds maximum allowed size")

    media = await service.upload_image(
        raw_bytes=raw_bytes,
        original_filename=file.filename or "image",
        uploaded_by=current_user.id,
    )
    return MediaFileOut.model_validate(media)


@admin_router.get("", response_model=MediaListResponse)
async def list_media(
    _staff: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN, UserRole.STAFF))],
    service: Annotated[MediaService, Depends(get_media_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> MediaListResponse:
    items, total = await service.list_files(limit=limit, offset=offset)
    return MediaListResponse(
        items=[MediaFileOut.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@admin_router.delete("/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    media_id: UUID,
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[MediaService, Depends(get_media_service)],
) -> None:
    await service.delete_file(media_id)
