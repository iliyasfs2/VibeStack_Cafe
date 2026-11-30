import asyncio
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import Base, create_engine_and_session_factory
from app.core.enums import UserRole
from app.core.security import hash_password
from app.main import _ensure_sqlite_columns
from app.modules.auth.models import User
from app.modules.cafe.models import (
    CafeCategory,
    CafeDiscountCode,
    CafeMenuItem,
    CafeOrder,
    CafeOrderItem,
    CafeSettings,
    CafeTable,
    DiscountType,
)
from app.modules.media.models import MediaFile
from app.modules.media.repository import MediaRepository
from app.modules.media.service import MediaService
from app.modules.media.storage import LocalMediaStorage
from app.modules.notifications.models import NotificationLog
from app.modules.payments.models import PaymentTransaction
from app.modules.settings_cms.models import ContentBlock, SiteConfig

_ = (
    CafeOrderItem,
    MediaFile,
    NotificationLog,
    PaymentTransaction,
    ContentBlock,
)

ASSETS_DIR = Path(__file__).parent / "seed_assets"


def _load_asset_or_fallback(filename: str, bg: tuple[int, int, int]) -> bytes:
    path = ASSETS_DIR / filename
    if path.exists():
        return path.read_bytes()
    img = Image.new("RGB", (600, 600), color=bg)
    draw = ImageDraw.Draw(img)
    draw.ellipse((110, 110, 490, 490), fill=(250, 245, 237))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


async def seed() -> None:
    settings = get_settings()
    engine, session_factory = create_engine_and_session_factory(settings)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_sqlite_columns(conn)

    async with session_factory() as db:
        admin_res = await db.execute(select(User).where(User.email == "admin@cafe.ir"))
        admin = admin_res.scalar_one_or_none()
        if admin is None:
            admin = User(
                full_name="مدیر کافه وایب",
                email="admin@cafe.ir",
                phone="09120001122",
                hashed_password=hash_password("123456"),
                role=UserRole.ADMIN,
                is_active=True,
            )
            db.add(admin)
            await db.flush()
        else:
            admin.full_name = "مدیر کافه وایب"
            admin.hashed_password = hash_password("123456")

        existing_cfg = (
            await db.execute(select(SiteConfig).where(SiteConfig.config_key == "default"))
        ).scalar_one_or_none()
        default_social = {"instagram": "https://instagram.com/cafevibe.ir"}
        default_extra = {
            "wifi_ssid": "CafeVibe-Guest",
            "wifi_password": "vibe1405",
            "latitude": "35.7575",
            "longitude": "51.4100",
            "map_url": "https://maps.google.com/?q=35.7575,51.4100",
            "roast_origin": "اتیوپی یرگاچف · برشته‌کاری روزانه",
        }
        if existing_cfg is None:
            db.add(
                SiteConfig(
                    config_key="default",
                    site_name="کافه وایب",
                    tagline="قهوه تخصصی · شیرینی روز",
                    phone="021-88441122",
                    address="تهران، خیابان ولیعصر، بالاتر از پارک ساعی، پلاک 124",
                    working_hours="همه‌روزه 8:00 صبح تا 11:30 شب",
                    social_links=default_social,
                    extra=default_extra,
                )
            )
        else:
            existing_cfg.site_name = "کافه وایب"
            existing_cfg.tagline = "قهوه تخصصی · شیرینی روز"
            if not existing_cfg.phone:
                existing_cfg.phone = "021-88441122"
            if not existing_cfg.address:
                existing_cfg.address = "تهران، خیابان ولیعصر، بالاتر از پارک ساعی، پلاک 124"
            if not existing_cfg.working_hours:
                existing_cfg.working_hours = "همه‌روزه 8:00 صبح تا 11:30 شب"
            if not existing_cfg.social_links:
                existing_cfg.social_links = default_social
            merged_extra = dict(existing_cfg.extra or {})
            for k, v in default_extra.items():
                merged_extra.setdefault(k, v)
            existing_cfg.extra = merged_extra

        cafe_cfg = (
            await db.execute(select(CafeSettings).where(CafeSettings.id == 1))
        ).scalar_one_or_none()
        if cafe_cfg is None:
            db.add(CafeSettings(id=1, is_accepting_orders=True))

        media_service = MediaService(
            repo=MediaRepository(db),
            storage=LocalMediaStorage(
                base_dir=Path(settings.MEDIA_DIR),
                url_prefix=settings.MEDIA_URL_PREFIX,
            ),
            settings=settings,
        )

        # Upload 8 distinct item photos converted automatically to WebP
        asset_urls: dict[str, str] = {}
        for key in (
            "latte",
            "espresso",
            "cappuccino",
            "brew",
            "iced",
            "coldbrew",
            "cake",
            "croissant",
        ):
            uploaded = await media_service.upload_image(
                _load_asset_or_fallback(f"{key}.jpg", (243, 234, 221)),
                f"{key}.jpg",
                admin.id,
            )
            asset_urls[key] = uploaded.url

        existing_cats = list((await db.execute(select(CafeCategory))).scalars().all())
        if not existing_cats:
            c_esp = CafeCategory(title="اسپرسو بار", slug="espresso-bar", sort_order=1)
            c_brew = CafeCategory(title="قهوه دمی", slug="slow-bar", sort_order=2)
            c_iced = CafeCategory(title="سردنوش", slug="iced-bar", sort_order=3)
            c_sweet = CafeCategory(title="کیک و شیرینی", slug="bakery", sort_order=4)
            db.add_all([c_esp, c_brew, c_iced, c_sweet])
            await db.flush()

            db.add_all(
                [
                    CafeMenuItem(
                        category_id=c_esp.id,
                        name="لاته وایب",
                        description="اسپرسو و شیر مخملی",
                        price_toman=98000,
                        image_url=asset_urls["latte"],
                        sort_order=1,
                    ),
                    CafeMenuItem(
                        category_id=c_esp.id,
                        name="اسپرسو دبل",
                        description="عربیکا با کرمای فندقی",
                        price_toman=72000,
                        image_url=asset_urls["espresso"],
                        sort_order=2,
                    ),
                    CafeMenuItem(
                        category_id=c_esp.id,
                        name="کاپوچینو",
                        description="اسپرسو و فوم شیر",
                        price_toman=92000,
                        image_url=asset_urls["cappuccino"],
                        sort_order=3,
                    ),
                    CafeMenuItem(
                        category_id=c_brew.id,
                        name="دمی V60 کنیا",
                        description="دم‌آوری با طعم مرکبات",
                        price_toman=125000,
                        image_url=asset_urls["brew"],
                        sort_order=1,
                    ),
                    CafeMenuItem(
                        category_id=c_iced.id,
                        name="آیس کارامل ماکیاتو",
                        description="اسپرسو سرد و کارامل",
                        price_toman=112000,
                        image_url=asset_urls["iced"],
                        sort_order=1,
                    ),
                    CafeMenuItem(
                        category_id=c_iced.id,
                        name="کلدبرو",
                        description="دم‌آوری سرد 18 ساعته",
                        price_toman=108000,
                        image_url=asset_urls["coldbrew"],
                        sort_order=2,
                    ),
                    CafeMenuItem(
                        category_id=c_sweet.id,
                        name="چیزکیک سن‌سباستین",
                        description="کیک تنوری با سس شکلات",
                        price_toman=145000,
                        image_url=asset_urls["cake"],
                        sort_order=1,
                    ),
                    CafeMenuItem(
                        category_id=c_sweet.id,
                        name="کروسان بادام",
                        description="خمیر کره‌ای با بادام",
                        price_toman=118000,
                        image_url=asset_urls["croissant"],
                        is_available=True,
                        sort_order=2,
                    ),
                ]
            )
        else:
            # Shorten category titles & update existing items with concise copy + unique item photos
            cat_title_updates = {
                "slow-bar": "قهوه دمی",
                "iced-bar": "سردنوش",
                "bakery": "کیک و شیرینی",
            }
            for cat in existing_cats:
                if cat.slug in cat_title_updates:
                    cat.title = cat_title_updates[cat.slug]

            all_items = list((await db.execute(select(CafeMenuItem))).scalars().all())
            has_croissant = False
            bakery_cat = next((c for c in existing_cats if c.slug == "bakery"), None)
            for item in all_items:
                item.badge = None
                item.is_featured = False
                if "لاته" in item.name:
                    item.name = "لاته وایب"
                    item.description = "اسپرسو و شیر مخملی"
                    item.image_url = asset_urls["latte"]
                elif "اسپرسو" in item.name:
                    item.name = "اسپرسو دبل"
                    item.description = "عربیکا با کرمای فندقی"
                    item.image_url = asset_urls["espresso"]
                elif "کاپوچینو" in item.name:
                    item.name = "کاپوچینو"
                    item.description = "اسپرسو و فوم شیر"
                    item.image_url = asset_urls["cappuccino"]
                elif "V60" in item.name:
                    item.name = "دمی V60 کنیا"
                    item.description = "دم‌آوری با طعم مرکبات"
                    item.image_url = asset_urls["brew"]
                elif "آیس" in item.name:
                    item.name = "آیس کارامل ماکیاتو"
                    item.description = "اسپرسو سرد و کارامل"
                    item.image_url = asset_urls["iced"]
                elif "کلدبرو" in item.name:
                    item.name = "کلدبرو"
                    item.description = "دم‌آوری سرد 18 ساعته"
                    item.image_url = asset_urls["coldbrew"]
                elif "چیزکیک" in item.name:
                    item.name = "چیزکیک سن‌سباستین"
                    item.description = "کیک تنوری با سس شکلات"
                    item.image_url = asset_urls["cake"]
                elif "کروسان" in item.name:
                    has_croissant = True
                    item.name = "کروسان بادام"
                    item.description = "خمیر کره‌ای با بادام"
                    item.image_url = asset_urls["croissant"]
                    item.is_available = True

            if not has_croissant and bakery_cat is not None:
                db.add(
                    CafeMenuItem(
                        category_id=bakery_cat.id,
                        name="کروسان بادام",
                        description="خمیر هزارلایه کره‌ای و بادام",
                        price_toman=118000,
                        image_url=asset_urls["croissant"],
                        is_available=True,
                        sort_order=2,
                    )
                )

        existing_tables = list((await db.execute(select(CafeTable))).scalars().all())
        if not existing_tables:
            t1 = CafeTable(name="میز 1", code="T1")
            t2 = CafeTable(name="میز 2", code="T2")
            t3 = CafeTable(name="میز 3", code="T3")
            db.add_all([t1, t2, t3])
            await db.flush()
            existing_tables = [t1, t2, t3]
        else:
            clean_table_names = {"T1": "میز 1", "T2": "میز 2", "T3": "میز 3"}
            table_name_by_id = {}
            for tbl in existing_tables:
                if tbl.code in clean_table_names:
                    tbl.name = clean_table_names[tbl.code]
                table_name_by_id[tbl.id] = tbl.name

            existing_orders = list((await db.execute(select(CafeOrder))).scalars().all())
            for order in existing_orders:
                if order.table_id in table_name_by_id:
                    order.table_name_snapshot = table_name_by_id[order.table_id]

        existing_disc = (
            await db.execute(select(CafeDiscountCode).where(CafeDiscountCode.code == "WELCOME20"))
        ).scalar_one_or_none()
        if existing_disc is None:
            db.add(
                CafeDiscountCode(
                    code="WELCOME20",
                    discount_type=DiscountType.PERCENT,
                    value=20,
                    min_order_toman=100000,
                )
            )

        await db.commit()
        for tbl in existing_tables:
            print(f"TABLE_QR|{tbl.code}|{tbl.name}|http://localhost:3000/t/{tbl.qr_token}")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(seed())
