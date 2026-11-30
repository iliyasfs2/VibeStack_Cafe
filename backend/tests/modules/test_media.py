from io import BytesIO
from pathlib import Path
from uuid import uuid4

from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.enums import UserRole
from app.core.security import hash_password
from app.modules.auth.models import User


def _make_png_bytes(width: int = 800, height: int = 600) -> bytes:
    image = Image.new("RGB", (width, height), color=(20, 120, 200))
    buf = BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


async def _login_as(
    client: AsyncClient,
    db_session: AsyncSession,
    role: UserRole,
) -> None:
    email = f"{role.value}-{uuid4().hex[:6]}@vibestack.dev"
    user = User(
        full_name=role.value,
        email=email,
        hashed_password=hash_password("StrongPass123!"),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.flush()
    client.cookies.clear()
    await client.post(
        "/api/v1/auth/login",
        json={"identifier": email, "password": "StrongPass123!"},
    )


async def test_upload_converts_to_webp_resizes_and_serves_file(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await _login_as(client, db_session, UserRole.STAFF)
    oversized_png = _make_png_bytes(width=2400, height=1200)

    res = await client.post(
        "/api/v1/admin/media",
        files={"file": ("banner.png", oversized_png, "image/png")},
    )
    assert res.status_code == 201
    data = res.json()
    assert data["mime_type"] == "image/webp"
    assert data["width"] == test_settings.MEDIA_MAX_DIMENSION
    assert data["height"] == 960
    assert data["url"].startswith("/uploads/")

    saved_file = Path(test_settings.MEDIA_DIR) / data["file_key"]
    assert saved_file.exists()

    served = await client.get(data["url"])
    assert served.status_code == 200


async def test_upload_rejects_invalid_and_oversized_files(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await _login_as(client, db_session, UserRole.ADMIN)

    invalid_res = await client.post(
        "/api/v1/admin/media",
        files={"file": ("evil.txt", b"not an image", "text/plain")},
    )
    assert invalid_res.status_code == 400

    too_big = b"x" * (test_settings.MEDIA_MAX_BYTES + 10)
    oversized_res = await client.post(
        "/api/v1/admin/media",
        files={"file": ("huge.png", too_big, "image/png")},
    )
    assert oversized_res.status_code == 400


async def test_list_and_delete_media_rbac(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await _login_as(client, db_session, UserRole.STAFF)
    upload = await client.post(
        "/api/v1/admin/media",
        files={"file": ("thumb.png", _make_png_bytes(200, 200), "image/png")},
    )
    media_id = upload.json()["id"]
    file_key = upload.json()["file_key"]

    listed = await client.get("/api/v1/admin/media")
    assert listed.status_code == 200
    assert listed.json()["total"] == 1

    staff_delete = await client.delete(f"/api/v1/admin/media/{media_id}")
    assert staff_delete.status_code == 403

    await _login_as(client, db_session, UserRole.ADMIN)
    admin_delete = await client.delete(f"/api/v1/admin/media/{media_id}")
    assert admin_delete.status_code == 204
    assert not (Path(test_settings.MEDIA_DIR) / file_key).exists()
