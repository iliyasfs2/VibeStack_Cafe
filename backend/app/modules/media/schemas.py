from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class MediaFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_key: str
    url: str
    original_filename: str
    mime_type: str
    size_bytes: int
    width: int
    height: int
    uploaded_by: UUID
    created_at: datetime


class MediaListResponse(BaseModel):
    items: list[MediaFileOut]
    total: int
    limit: int
    offset: int
