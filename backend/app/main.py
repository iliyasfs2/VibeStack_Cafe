import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.backup import run_database_backup_async
from app.core.config import Environment, Settings, get_settings
from app.core.database import Base, create_engine_and_session_factory
from app.core.exceptions import register_exception_handlers
from app.core.health import router as health_router
from app.core.presence import router as presence_router
from app.core.redis import close_redis_client, create_redis_client
from app.modules.auth import admin_router as auth_admin_router
from app.modules.auth import router as auth_router
from app.modules.auth.models import User
from app.modules.cafe import admin_router as cafe_admin_router
from app.modules.cafe import router as cafe_router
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
from app.modules.media import admin_router as media_admin_router
from app.modules.media.models import MediaFile
from app.modules.notifications import (
    admin_router as notifications_admin_router,
)
from app.modules.notifications import get_sms_health_snapshot
from app.modules.notifications.models import NotificationLog
from app.modules.payments import admin_router as payments_admin_router
from app.modules.payments import router as payments_router
from app.modules.payments.models import PaymentTransaction
from app.modules.settings_cms import admin_router as settings_cms_admin_router
from app.modules.settings_cms import router as settings_cms_router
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


async def _ensure_sqlite_columns(conn: AsyncConnection) -> None:
    if conn.dialect.name != "sqlite":
        return
    info = await conn.execute(text("PRAGMA table_info(cafe_orders)"))
    cols = {row[1] for row in info.fetchall()}
    if cols and "loyalty_awarded" not in cols:
        await conn.execute(
            text("ALTER TABLE cafe_orders ADD COLUMN loyalty_awarded BOOLEAN NOT NULL DEFAULT 0")
        )


async def _auto_backup_loop(settings: Settings) -> None:
    await asyncio.sleep(15)
    interval_seconds = max(3600, settings.BACKUP_INTERVAL_HOURS * 3600)
    while True:
        with suppress(Exception):
            await run_database_backup_async(settings)
        await asyncio.sleep(interval_seconds)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    engine, session_factory = create_engine_and_session_factory(settings)
    redis = create_redis_client(settings)

    app.state.db_engine = engine
    app.state.session_factory = session_factory
    app.state.redis = redis

    if settings.ENVIRONMENT == Environment.DEVELOPMENT and settings.DATABASE_URL.startswith(
        "sqlite"
    ):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            await _ensure_sqlite_columns(conn)

    backup_task: asyncio.Task[None] | None = None
    if settings.ENABLE_AUTO_BACKUP and settings.ENVIRONMENT != Environment.TEST:
        backup_task = asyncio.create_task(_auto_backup_loop(settings))

    try:
        yield
    finally:
        if backup_task is not None:
            backup_task.cancel()
            with suppress(asyncio.CancelledError):
                await backup_task
        await close_redis_client(redis)
        await engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings or get_settings()
    resolved_settings.enforce_production_security()
    app = FastAPI(
        title=resolved_settings.APP_NAME,
        lifespan=lifespan,
    )
    app.state.settings = resolved_settings
    app.state.sms_health_hook = get_sms_health_snapshot
    app.state.active_modules = [
        "auth",
        "settings_cms",
        "media",
        "notifications",
        "payments",
        "cafe",
    ]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(presence_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(auth_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(auth_admin_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(settings_cms_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(settings_cms_admin_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(media_admin_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(notifications_admin_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(payments_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(payments_admin_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(cafe_router, prefix=resolved_settings.API_V1_PREFIX)
    app.include_router(cafe_admin_router, prefix=resolved_settings.API_V1_PREFIX)

    media_path = Path(resolved_settings.MEDIA_DIR)
    media_path.mkdir(parents=True, exist_ok=True)
    app.mount(
        resolved_settings.MEDIA_URL_PREFIX,
        StaticFiles(directory=media_path),
        name="media",
    )

    return app


app = create_app()
