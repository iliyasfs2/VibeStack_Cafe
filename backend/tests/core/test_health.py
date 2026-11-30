from httpx import AsyncClient

from app.core.config import Settings


async def test_public_health_returns_ok(client: AsyncClient) -> None:
    response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


async def test_internal_health_requires_valid_token(client: AsyncClient) -> None:
    missing = await client.get("/internal/health")
    wrong = await client.get("/internal/health", headers={"X-Monitor-Token": "wrong"})

    assert missing.status_code == 401
    assert wrong.status_code == 401


async def test_internal_health_returns_system_status(
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    p1 = await client.post("/api/v1/presence/ping", json={"session_id": "sess-alpha"})
    p2 = await client.post("/api/v1/presence/ping", json={"session_id": "sess-beta"})
    assert p1.status_code == 200
    assert p2.status_code == 200
    assert p2.json() == {"active_users": 2, "peak_users": 2}

    response = await client.get(
        "/internal/health",
        headers={"X-Monitor-Token": test_settings.MONITOR_TOKEN},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "auth" in data["active_modules"]
    assert data["database"]["status"] == "ok"
    assert data["redis"]["status"] == "ok"
    assert data["presence"] == {"active_users": 2, "peak_users": 2}
    assert 0 <= data["system"]["cpu_percent"] <= 100
    assert 0 <= data["system"]["memory_percent"] <= 100
    assert data["system"]["memory_total_gb"] > 0
    assert 0 <= data["system"]["disk_percent"] <= 100
    assert data["system"]["disk_total_gb"] > 0
    assert data["sms"]["provider"] == "console"
    assert data["sms"]["enabled"] is True
    assert data["sms"]["balance"] == 100000
    assert data["payment"]["gateway"] == "mock"
    assert data["payment"]["status"] == "ok"
