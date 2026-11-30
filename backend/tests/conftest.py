from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from fakeredis.aioredis import FakeRedis
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Environment, Settings, get_settings
from app.core.database import Base, get_db
from app.core.redis import get_redis
from app.main import create_app
from app.modules.auth.models import User
from app.modules.cafe.models import (
    CafeCategory,
    CafeDiscountCode,
    CafeLoyaltyAccount,
    CafeMenuItem,
    CafeOrder,
    CafeOrderFeedback,
    CafeOrderItem,
    CafeSettings,
    CafeTable,
    CafeWaiterCall,
)
from app.modules.media.models import MediaFile
from app.modules.notifications.models import NotificationLog
from app.modules.payments.models import PaymentTransaction
from app.modules.settings_cms.models import ContentBlock, SiteConfig

_ = (
    User,
    MediaFile,
    NotificationLog,
    PaymentTransaction,
    ContentBlock,
    SiteConfig,
    CafeSettings,
    CafeCategory,
    CafeMenuItem,
    CafeTable,
    CafeDiscountCode,
    CafeOrder,
    CafeOrderItem,
    CafeWaiterCall,
    CafeLoyaltyAccount,
    CafeOrderFeedback,
)


@pytest.fixture
def test_settings(tmp_path: Path) -> Settings:
    return Settings(
        APP_NAME="VibeStack Test API",
        ENVIRONMENT=Environment.TEST,
        DATABASE_URL="sqlite+aiosqlite:///:memory:",
        REDIS_URL="redis://localhost:6379/0",
        JWT_SECRET_KEY="test-secret-key-at-least-32-characters-long",
        ACCESS_TOKEN_EXPIRE_MINUTES=15,
        REFRESH_TOKEN_EXPIRE_DAYS=7,
        MONITOR_TOKEN="test-monitor-token",
        MEDIA_DIR=str(tmp_path / "uploads"),
        SMS_PROVIDER="console",
        PAYMENT_GATEWAY="mock",
        COCKPIT_INGEST_URL="",
        COCKPIT_INGEST_KEY="",
    )


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    async with session_factory() as session:
        yield session

    await engine.dispose()


@pytest.fixture
async def fake_redis() -> AsyncGenerator[FakeRedis, None]:
    redis = FakeRedis(decode_responses=True)
    yield redis
    await redis.aclose()


@pytest.fixture
def test_app(
    test_settings: Settings,
    db_session: AsyncSession,
    fake_redis: FakeRedis,
) -> FastAPI:
    app = create_app(test_settings)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    async def override_get_redis() -> FakeRedis:
        return fake_redis

    app.dependency_overrides[get_settings] = lambda: test_settings
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_redis] = override_get_redis
    return app


@pytest.fixture
async def client(test_app: FastAPI) -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://test") as async_client:
        yield async_client
