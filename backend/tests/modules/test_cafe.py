from datetime import UTC, datetime
from io import BytesIO
from uuid import uuid4

from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import hash_password
from app.modules.auth.models import User
from app.modules.cafe.service import CafeService


async def _login_as(
    client: AsyncClient,
    db_session: AsyncSession,
    role: UserRole,
) -> tuple[str, str]:
    email = f"{role.value}-{uuid4().hex[:6]}@cafe.dev"
    user = User(
        full_name=f"User {role.value}",
        email=email,
        hashed_password=hash_password("StrongPass123!"),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.flush()
    res = await client.post(
        "/api/v1/auth/login",
        json={"identifier": email, "password": "StrongPass123!"},
    )
    assert res.status_code == 200
    body = res.json()
    client.cookies.clear()
    return str(body["user"]["id"]), str(body["access_token"])


def _make_png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (400, 300), color=(110, 72, 45)).save(buf, format="PNG")
    return buf.getvalue()


async def test_cafe_menu_webp_table_qr_and_stock_toggle(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, admin_token = await _login_as(client, db_session, UserRole.ADMIN)
    headers = {"Authorization": f"Bearer {admin_token}"}

    # Upload menu photo through core WebP media pipeline
    upload = await client.post(
        "/api/v1/admin/media",
        headers=headers,
        files={"file": ("latte.png", _make_png_bytes(), "image/png")},
    )
    assert upload.status_code == 201
    webp_url = upload.json()["url"]
    assert webp_url.endswith(".webp")

    # Create category & items
    cat_res = await client.post(
        "/api/v1/admin/cafe/categories",
        headers=headers,
        json={"title": "اسپرسو بار", "slug": "espresso-bar", "sort_order": 1},
    )
    assert cat_res.status_code == 201
    cat_id = cat_res.json()["id"]

    latte_res = await client.post(
        "/api/v1/admin/cafe/items",
        headers=headers,
        json={
            "category_id": cat_id,
            "name": "لاته تخصصی",
            "description": "اسپرسو دبل با شیر تازه",
            "price_toman": 95000,
            "image_url": webp_url,
            "badge": "پیشنهاد باریستا",
            "is_featured": True,
        },
    )
    assert latte_res.status_code == 201
    latte_id = latte_res.json()["id"]

    cake_res = await client.post(
        "/api/v1/admin/cafe/items",
        headers=headers,
        json={
            "category_id": cat_id,
            "name": "چیزکیک سن‌سباستین",
            "price_toman": 135000,
        },
    )
    assert cake_res.status_code == 201
    cake_id = cake_res.json()["id"]

    # Create table & download printable SVG QR code
    table_res = await client.post(
        "/api/v1/admin/cafe/tables",
        headers=headers,
        json={"name": "میز ۱", "code": "T1"},
    )
    assert table_res.status_code == 201
    table_data = table_res.json()
    qr_token = table_data["qr_token"]
    assert f"/t/{qr_token}" in table_data["qr_target_url"]

    svg_res = await client.get(
        f"/api/v1/admin/cafe/tables/{table_data['id']}/qr.svg",
        headers=headers,
    )
    assert svg_res.status_code == 200
    assert "image/svg+xml" in svg_res.headers["content-type"]
    assert "<svg" in svg_res.text

    # Guest scans QR code (no auth needed) -> gets table info + categorized menu
    guest_menu = await client.get(f"/api/v1/cafe/tables/{qr_token}/menu")
    assert guest_menu.status_code == 200
    menu_body = guest_menu.json()
    assert menu_body["table"]["name"] == "میز ۱"
    assert menu_body["can_order_now"] is True
    assert len(menu_body["featured_items"]) == 1
    assert menu_body["featured_items"][0]["id"] == latte_id
    assert len(menu_body["categories"][0]["items"]) == 2

    # Barista toggles cake out-of-stock in 1 click -> ordering cake is blocked immediately
    toggle = await client.patch(
        f"/api/v1/admin/cafe/items/{cake_id}/availability",
        headers=headers,
        json={"is_available": False},
    )
    assert toggle.status_code == 200
    assert toggle.json()["is_available"] is False

    blocked_order = await client.post(
        "/api/v1/cafe/orders",
        json={
            "qr_token": qr_token,
            "items": [{"menu_item_id": cake_id, "quantity": 1}],
            "payment_method": "pay_at_table",
        },
    )
    assert blocked_order.status_code == 400
    assert "ناموجود" in blocked_order.json()["error"]["message"]


async def test_cafe_dual_payment_discounts_barista_queue_reorder_and_reports(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, staff_token = await _login_as(client, db_session, UserRole.STAFF)
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    cat = (
        await client.post(
            "/api/v1/admin/cafe/categories",
            headers=staff_headers,
            json={"title": "گرم‌نوش", "slug": "hot-drinks"},
        )
    ).json()
    americano = (
        await client.post(
            "/api/v1/admin/cafe/items",
            headers=staff_headers,
            json={"category_id": cat["id"], "name": "آمریکانو", "price_toman": 80000},
        )
    ).json()
    mocha = (
        await client.post(
            "/api/v1/admin/cafe/items",
            headers=staff_headers,
            json={"category_id": cat["id"], "name": "موکا", "price_toman": 100000},
        )
    ).json()

    t1 = (
        await client.post(
            "/api/v1/admin/cafe/tables",
            headers=staff_headers,
            json={"name": "میز ۱", "code": "TB1"},
        )
    ).json()
    t2 = (
        await client.post(
            "/api/v1/admin/cafe/tables",
            headers=staff_headers,
            json={"name": "میز ۲", "code": "TB2"},
        )
    ).json()

    # Create 20% discount code (maxuses=2)
    disc_res = await client.post(
        "/api/v1/admin/cafe/discounts",
        headers=staff_headers,
        json={
            "code": "welcome20",
            "discount_type": "percent",
            "value": 20,
            "min_order_toman": 100000,
            "max_uses": 2,
        },
    )
    assert disc_res.status_code == 201
    assert disc_res.json()["code"] == "WELCOME20"

    preview = await client.post(
        "/api/v1/cafe/discounts/validate",
        json={"code": "welcome20", "subtotal_toman": 200000},
    )
    assert preview.status_code == 200
    assert preview.json()["valid"] is True
    assert preview.json()["discount_toman"] == 40000
    assert preview.json()["final_total_toman"] == 160000

    # 1) Guest at Table 1 places ONLINE payment order (2x Mocha = 200,000 - 40,000 = 160,000)
    online_order_res = await client.post(
        "/api/v1/cafe/orders",
        json={
            "qr_token": t1["qr_token"],
            "items": [{"menu_item_id": mocha["id"], "quantity": 2}],
            "payment_method": "online",
            "discount_code": "WELCOME20",
            "customer_name": "سارا",
        },
    )
    assert online_order_res.status_code == 201
    online_order = online_order_res.json()
    assert online_order["subtotal_toman"] == 200000
    assert online_order["discount_toman"] == 40000
    assert online_order["total_toman"] == 160000
    assert online_order["payment_status"] == "pending"
    assert online_order["payment_url"] is not None
    assert online_order["reorder_token"] is not None

    verify_res = await client.post(
        f"/api/v1/cafe/orders/{online_order['id']}/verify-payment",
        json={"authority": online_order["payment_authority"], "status": "OK"},
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["payment_status"] == "paid"

    # 2) Guest at Table 2 places PAY_AT_TABLE order (1x Americano = 80,000)
    table_order_res = await client.post(
        "/api/v1/cafe/orders",
        json={
            "qr_token": t2["qr_token"],
            "items": [{"menu_item_id": americano["id"], "quantity": 1}],
            "payment_method": "pay_at_table",
        },
    )
    assert table_order_res.status_code == 201
    table_order = table_order_res.json()
    assert table_order["payment_status"] == "unpaid"

    # Barista Live Queue contains both active orders
    queue_res = await client.get("/api/v1/admin/cafe/orders/queue", headers=staff_headers)
    assert queue_res.status_code == 200
    assert len(queue_res.json()) == 2

    # Progress Table 2 order through placed -> preparing -> ready -> delivered & settle payment
    for next_st in ("preparing", "ready", "delivered"):
        st_res = await client.patch(
            f"/api/v1/admin/cafe/orders/{table_order['id']}/status",
            headers=staff_headers,
            json={"status": next_st},
        )
        assert st_res.status_code == 200
        assert st_res.json()["status"] == next_st

    settled = await client.patch(
        f"/api/v1/admin/cafe/orders/{table_order['id']}/mark-paid",
        headers=staff_headers,
    )
    assert settled.status_code == 200
    assert settled.json()["payment_status"] == "paid"

    # Delivered order leaves barista active queue (only Table 1 order remains in queue)
    queue_after = await client.get("/api/v1/admin/cafe/orders/queue", headers=staff_headers)
    assert len(queue_after.json()) == 1
    assert queue_after.json()[0]["id"] == online_order["id"]

    # 3) 1-Click Guest Reorder (wrong token blocked, valid token succeeds on Table 2)
    bad_reorder = await client.post(
        f"/api/v1/cafe/orders/{online_order['id']}/reorder",
        json={"reorder_token": "wrong-token", "payment_method": "pay_at_table"},
    )
    assert bad_reorder.status_code == 403

    good_reorder = await client.post(
        f"/api/v1/cafe/orders/{online_order['id']}/reorder",
        json={
            "reorder_token": online_order["reorder_token"],
            "qr_token": t2["qr_token"],
            "payment_method": "pay_at_table",
        },
    )
    assert good_reorder.status_code == 201
    assert good_reorder.json()["reordered_from_id"] == online_order["id"]
    assert good_reorder.json()["table_name_snapshot"] == "میز ۲"
    assert good_reorder.json()["total_toman"] == 200000

    # 4) Daily Sales Summary & Top-Selling Items
    report = await client.get("/api/v1/admin/cafe/reports/summary?days=1", headers=staff_headers)
    assert report.status_code == 200
    summary = report.json()
    assert summary["total_orders"] == 3
    assert summary["paid_orders"] == 2
    assert summary["online_revenue_toman"] == 160000
    assert summary["pay_at_table_revenue_toman"] == 80000
    assert summary["gross_revenue_toman"] == 240000
    assert summary["total_discount_given_toman"] == 40000
    assert summary["top_selling_items"][0]["name"] == "موکا"
    assert summary["top_selling_items"][0]["quantity_sold"] == 2


async def test_working_hours_lock_rbac_and_cockpit_module_discovery(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    # Direct unit verification of Tehran daytime & overnight working-hour windows
    # 10:00 UTC == 13:30 Tehran
    noon_utc = datetime(2026, 11, 24, 10, 0, tzinfo=UTC)
    ok_day, _ = CafeService.evaluate_ordering_window(True, "08:00", "22:00", "بسته", noon_utc)
    assert ok_day is True
    closed_day, _ = CafeService.evaluate_ordering_window(True, "15:00", "23:00", "بسته", noon_utc)
    assert closed_day is False
    # Overnight window 18:00 -> 02:00: at 22:00 UTC == 01:30 Tehran -> open!
    late_utc = datetime(2026, 11, 24, 22, 0, tzinfo=UTC)
    ok_night, _ = CafeService.evaluate_ordering_window(True, "18:00", "02:00", "بسته", late_utc)
    assert ok_night is True

    _, admin_token = await _login_as(client, db_session, UserRole.ADMIN)
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    cat = (
        await client.post(
            "/api/v1/admin/cafe/categories",
            headers=admin_headers,
            json={"title": "دمی", "slug": "brew"},
        )
    ).json()
    v60 = (
        await client.post(
            "/api/v1/admin/cafe/items",
            headers=admin_headers,
            json={"category_id": cat["id"], "name": "قهوه V60", "price_toman": 110000},
        )
    ).json()
    tbl = (
        await client.post(
            "/api/v1/admin/cafe/tables",
            headers=admin_headers,
            json={"name": "میز ۵", "code": "T5"},
        )
    ).json()

    # Close cafe ordering via settings -> menu stays readable, ordering is locked
    await client.patch(
        "/api/v1/admin/cafe/settings",
        headers=admin_headers,
        json={"is_accepting_orders": False, "closed_message": "کافه فعلاً تعطیل است"},
    )
    menu = await client.get(f"/api/v1/cafe/tables/{tbl['qr_token']}/menu")
    assert menu.status_code == 200
    assert menu.json()["can_order_now"] is False

    locked = await client.post(
        "/api/v1/cafe/orders",
        json={
            "qr_token": tbl["qr_token"],
            "items": [{"menu_item_id": v60["id"], "quantity": 1}],
            "payment_method": "pay_at_table",
        },
    )
    assert locked.status_code == 400
    assert "تعطیل" in locked.json()["error"]["message"]

    # Customer role cannot touch admin/barista endpoints
    _, cust_token = await _login_as(client, db_session, UserRole.CUSTOMER)
    forbidden = await client.get(
        "/api/v1/admin/cafe/orders/queue",
        headers={"Authorization": f"Bearer {cust_token}"},
    )
    assert forbidden.status_code == 403

    # Internal health exposes "cafe" module for VibeStack Cockpit auto-discovery
    health = await client.get(
        "/internal/health",
        headers={"X-Monitor-Token": "test-monitor-token"},
    )
    assert health.status_code == 200
    assert "cafe" in health.json()["active_modules"]


async def test_waiter_call_loyalty_stamps_eta_and_feedback(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, staff_token = await _login_as(client, db_session, UserRole.STAFF)
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    cat = (
        await client.post(
            "/api/v1/admin/cafe/categories",
            headers=staff_headers,
            json={"title": "اسپرسو", "slug": "esp"},
        )
    ).json()
    item = (
        await client.post(
            "/api/v1/admin/cafe/items",
            headers=staff_headers,
            json={"category_id": cat["id"], "name": "لاته", "price_toman": 120000},
        )
    ).json()
    tbl = (
        await client.post(
            "/api/v1/admin/cafe/tables",
            headers=staff_headers,
            json={"name": "میز ۱", "code": "T1"},
        )
    ).json()

    # 1) Waiter Call from table + staff acknowledgement
    wcall = await client.post(
        "/api/v1/cafe/waiter-calls",
        json={"qr_token": tbl["qr_token"], "reason": "card_reader"},
    )
    assert wcall.status_code == 201
    open_calls = await client.get("/api/v1/admin/cafe/waiter-calls", headers=staff_headers)
    assert len(open_calls.json()) == 1
    assert open_calls.json()[0]["reason"] == "card_reader"

    ack = await client.patch(
        f"/api/v1/admin/cafe/waiter-calls/{wcall.json()['id']}/ack",
        headers=staff_headers,
    )
    assert ack.status_code == 200
    assert ack.json()["acknowledged"] is True
    remaining = await client.get("/api/v1/admin/cafe/waiter-calls", headers=staff_headers)
    assert len(remaining.json()) == 0

    # 2) Phone-only loyalty stamps (6 paid orders -> 1 reward worth 100,000 Toman) + ETA
    phone = "09125556677"
    last_order_id = ""
    for i in range(6):
        ord_res = await client.post(
            "/api/v1/cafe/orders",
            json={
                "qr_token": tbl["qr_token"],
                "items": [{"menu_item_id": item["id"], "quantity": 1}],
                "payment_method": "pay_at_table",
                "customer_phone": phone,
            },
        )
        assert ord_res.status_code == 201
        if i == 0:
            assert ord_res.json()["estimated_prep_minutes"] is not None
            assert ord_res.json()["estimated_prep_minutes"] >= 4
        oid = ord_res.json()["id"]
        last_order_id = oid
        await client.patch(f"/api/v1/admin/cafe/orders/{oid}/mark-paid", headers=staff_headers)

    loy = await client.get(f"/api/v1/cafe/loyalty/{phone}")
    assert loy.status_code == 200
    assert loy.json()["total_paid_orders"] == 6
    assert loy.json()["available_rewards"] == 1
    assert loy.json()["stamps_count"] == 0

    # Redeem the 100,000 Toman loyalty gift on the 7th order (120,000 -> 20,000 payable)
    redeem_res = await client.post(
        "/api/v1/cafe/orders",
        json={
            "qr_token": tbl["qr_token"],
            "items": [{"menu_item_id": item["id"], "quantity": 1}],
            "payment_method": "pay_at_table",
            "customer_phone": phone,
            "redeem_loyalty": True,
        },
    )
    assert redeem_res.status_code == 201
    assert redeem_res.json()["discount_toman"] == 100000
    assert redeem_res.json()["total_toman"] == 20000

    loy_after = await client.get(f"/api/v1/cafe/loyalty/{phone}")
    assert loy_after.json()["available_rewards"] == 0

    # 3) Private 3-second feedback after delivery
    for st in ("preparing", "ready", "delivered"):
        await client.patch(
            f"/api/v1/admin/cafe/orders/{last_order_id}/status",
            headers=staff_headers,
            json={"status": st},
        )

    fb_res = await client.post(
        f"/api/v1/cafe/orders/{last_order_id}/feedback",
        json={"rating": "great", "comment": "قهوه عالی بود"},
    )
    assert fb_res.status_code == 201
    fb_list = await client.get("/api/v1/admin/cafe/feedback", headers=staff_headers)
    assert len(fb_list.json()) == 1
    assert fb_list.json()[0]["rating"] == "great"
