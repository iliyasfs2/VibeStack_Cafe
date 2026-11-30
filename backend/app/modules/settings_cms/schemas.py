from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SiteConfigUpdateRequest(BaseModel):
    site_name: str = Field(min_length=1, max_length=120)
    tagline: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    email: str | None = Field(default=None, max_length=255)
    address: str | None = None
    working_hours: str | None = Field(default=None, max_length=255)
    logo_url: str | None = Field(default=None, max_length=500)
    social_links: dict[str, str] = Field(default_factory=dict)
    extra: dict[str, Any] = Field(default_factory=dict)


class SiteConfigOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    site_name: str
    tagline: str | None
    phone: str | None
    email: str | None
    address: str | None
    working_hours: str | None
    logo_url: str | None
    social_links: dict[str, str]
    extra: dict[str, Any]
    updated_at: datetime


class ContentBlockCreateRequest(BaseModel):
    section_key: str = Field(min_length=1, max_length=60)
    title: str = Field(min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=255)
    body: str | None = None
    image_url: str | None = Field(default=None, max_length=500)
    link_url: str | None = Field(default=None, max_length=500)
    sort_order: int = 0
    is_active: bool = True


class ContentBlockUpdateRequest(BaseModel):
    section_key: str | None = Field(default=None, min_length=1, max_length=60)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    subtitle: str | None = Field(default=None, max_length=255)
    body: str | None = None
    image_url: str | None = Field(default=None, max_length=500)
    link_url: str | None = Field(default=None, max_length=500)
    sort_order: int | None = None
    is_active: bool | None = None


class ContentBlockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    section_key: str
    title: str
    subtitle: str | None
    body: str | None
    image_url: str | None
    link_url: str | None
    sort_order: int
    is_active: bool
    created_at: datetime
    updated_at: datetime
