from fastapi import Depends, FastAPI
from httpx import AsyncClient

from app.core.config import Environment, Settings
from app.core.rate_limit import RateLimiter, _schedule_security_report
from app.core.redis import create_redis_client


async def test_rate_limiter_blocks_excess_requests(
    test_app: FastAPI,
    client: AsyncClient,
) -> None:
    limiter = RateLimiter(
        max_requests=2,
        window_seconds=60,
        key_prefix="test_rl",
        block_seconds=120,
    )

    @test_app.get("/_test/limited", dependencies=[Depends(limiter)])
    async def limited_route() -> dict[str, bool]:
        return {"ok": True}

    first = await client.get("/_test/limited")
    second = await client.get("/_test/limited")
    third = await client.get("/_test/limited")
    fourth = await client.get("/_test/limited")

    assert first.status_code == 200
    assert second.status_code == 200
    assert third.status_code == 429
    assert third.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
    assert fourth.status_code == 429


async def test_rate_limiter_never_leaks_to_cockpit_in_test_environment(
    monkeypatch: object,
) -> None:
    called = False

    def fail_create_task(*_args: object, **_kwargs: object) -> None:
        nonlocal called
        called = True
        raise AssertionError("Should not schedule Cockpit telemetry in test environment")

    import app.core.rate_limit as rl_module

    monkeypatch.setattr(rl_module.asyncio, "create_task", fail_create_task)  # type: ignore[attr-defined]

    test_env_settings = Settings(
        ENVIRONMENT=Environment.TEST,
        COCKPIT_INGEST_URL="http://127.0.0.1:8001",
        COCKPIT_INGEST_KEY="vs_leak_guard",
    )
    _schedule_security_report(
        settings=test_env_settings,
        client_ip="198.51.100.77",
        path="/_test/limited",
        key_prefix="test_rl",
    )
    assert called is False


async def test_production_rejects_insecure_memory_redis_and_sqlite() -> None:
    bad_prod = Settings(
        ENVIRONMENT=Environment.PRODUCTION,
        DATABASE_URL="sqlite+aiosqlite:///./dev.db",
        REDIS_URL="memory://localhost",
        COOKIE_SECURE=False,
    )
    issues = bad_prod.validate_production_readiness()
    assert len(issues) >= 4
    try:
        create_redis_client(bad_prod)
        raise AssertionError("Expected ValueError for memory:// Redis in production")
    except ValueError as exc:
        assert "forbidden in production" in str(exc)
