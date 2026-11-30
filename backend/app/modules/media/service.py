from datetime import UTC, datetime
from uuid import UUID, uuid4

from app.core.config import Settings
from app.core.exceptions import BadRequestError, NotFoundError
from app.modules.media.models import MediaFile
from app.modules.media.processor import process_image_to_webp
from app.modules.media.repository import MediaRepository
from app.modules.media.storage import MediaStorage


class MediaService:
    def __init__(
        self,
        repo: MediaRepository,
        storage: MediaStorage,
        settings: Settings,
    ) -> None:
        self.repo = repo
        self.storage = storage
        self.settings = settings

    async def upload_image(
        self,
        raw_bytes: bytes,
        original_filename: str,
        uploaded_by: UUID,
    ) -> MediaFile:
        if len(raw_bytes) > self.settings.MEDIA_MAX_BYTES:
            raise BadRequestError("File exceeds maximum allowed size")

        webp_bytes, width, height = process_image_to_webp(
            raw_bytes=raw_bytes,
            max_dimension=self.settings.MEDIA_MAX_DIMENSION,
            quality=self.settings.MEDIA_WEBP_QUALITY,
        )

        now = datetime.now(UTC)
        file_key = f"{now:%Y/%m}/{uuid4().hex}.webp"
        url = await self.storage.save(file_key, webp_bytes)

        media = MediaFile(
            file_key=file_key,
            url=url,
            original_filename=original_filename[:255] or "image",
            mime_type="image/webp",
            size_bytes=len(webp_bytes),
            width=width,
            height=height,
            uploaded_by=uploaded_by,
        )
        return await self.repo.create(media)

    async def list_files(self, limit: int, offset: int) -> tuple[list[MediaFile], int]:
        return await self.repo.list_files(limit=limit, offset=offset)

    async def delete_file(self, media_id: UUID) -> None:
        media = await self.repo.get_by_id(media_id)
        if not media:
            raise NotFoundError("Media file not found")
        await self.storage.delete(media.file_key)
        await self.repo.delete(media)
