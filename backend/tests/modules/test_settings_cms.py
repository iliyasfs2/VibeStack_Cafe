from uuid import uuid4

from fakeredis.aioredis import FakeRedis
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import hash_password
from app.modules.auth.models import User
from app.modules.settings_cms.service import SITE_CONFIG_CACHE_KEY


async def _login_user(
    client: AsyncClient,
    db_session: AsyncSession,
    role: UserRole,
) -> None:
    email = f"{role.value}-{uuid4().hex[:6]}@vibestack.dev"
    user = User(
        full_name=f"User {role.value}",
        email=email,
        hashed_password=hash_password("StrongPass123!"),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.flush()

    client.cookies.clear()
    res = await client.post(
        "/api/v1/auth/login",
        json={"identifier": email, "password": "StrongPass123!"},
    )
    assert res.status_code == 200


async def test_site_config_caching_and_invalidation(
    client: AsyncClient,
    db_session: AsyncSession,
    fake_redis: FakeRedis,
) -> None:
    initial = await client.get("/api/v1/site/config")
    assert initial.status_code == 200
    assert initial.json()["site_name"] == "VibeStack Site"
    assert await fake_redis.get(SITE_CONFIG_CACHE_KEY) is not None

    await _login_user(client, db_session, UserRole.CUSTOMER)
    denied = await client.put(
        "/api/v1/admin/site/config",
        json={"site_name": "Hacked Site"},
    )
    assert denied.status_code == 403

    await _login_user(client, db_session, UserRole.ADMIN)
    updated = await client.put(
        "/api/v1/admin/site/config",
        json={
            "site_name": "Roast & Brew Cafe",
            "tagline": "Specialty Coffee",
            "phone": "02188990011",
            "social_links": {"instagram": "@roastbrew"},
            "extra": {"delivery_fee": 35000},
        },
    )
    assert updated.status_code == 200
    assert updated.json()["site_name"] == "Roast & Brew Cafe"
    assert await fake_redis.get(SITE_CONFIG_CACHE_KEY) is None

    fetched = await client.get("/api/v1/site/config")
    assert fetched.status_code == 200
    assert fetched.json()["extra"] == {"delivery_fee": 35000}


async def test_content_blocks_crud_and_filtering(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _login_user(client, db_session, UserRole.ADMIN)

    b1 = await client.post(
        "/api/v1/admin/site/blocks",
        json={
            "section_key": "faq",
            "title": "Second question",
            "body": "Answer 2",
            "sort_order": 2,
            "is_active": True,
        },
    )
    b2 = await client.post(
        "/api/v1/admin/site/blocks",
        json={
            "section_key": "faq",
            "title": "First question",
            "body": "Answer 1",
            "sort_order": 1,
            "is_active": True,
        },
    )
    b3 = await client.post(
        "/api/v1/admin/site/blocks",
        json={
            "section_key": "faq",
            "title": "Hidden draft",
            "sort_order": 0,
            "is_active": False,
        },
    )
    assert b1.status_code == 201
    assert b2.status_code == 201
    assert b3.status_code == 201

    public_faq = await client.get("/api/v1/site/blocks", params={"section": "faq"})
    assert public_faq.status_code == 200
    titles = [item["title"] for item in public_faq.json()]
    assert titles == ["First question", "Second question"]

    admin_faq = await client.get("/api/v1/admin/site/blocks", params={"section": "faq"})
    assert len(admin_faq.json()) == 3

    block_id = b1.json()["id"]
    patched = await client.patch(
        f"/api/v1/admin/site/blocks/{block_id}",
        json={"title": "Updated question"},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Updated question"

    deleted = await client.delete(f"/api/v1/admin/site/blocks/{block_id}")
    assert deleted.status_code == 204

    missing = await client.delete(f"/api/v1/admin/site/blocks/{uuid4()}")
    assert missing.status_code == 404
