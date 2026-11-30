import asyncio
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core import exceptions as core_exceptions
from app.core.config import Settings
from app.core.exceptions import ConflictError, NotFoundError


class SampleBody(BaseModel):
    count: int


async def test_domain_and_validation_errors_have_uniform_shape(
    test_app: FastAPI,
    client: AsyncClient,
) -> None:
    @test_app.get("/_test/not-found")
    async def route_not_found() -> None:
        raise NotFoundError("Item missing")

    @test_app.get("/_test/conflict")
    async def route_conflict() -> None:
        raise ConflictError("Already exists", details={"field": "slug"})

    @test_app.post("/_test/validate")
    async def route_validate(body: SampleBody) -> dict[str, int]:
        return {"count": body.count}

    res_404 = await client.get("/_test/not-found")
    res_409 = await client.get("/_test/conflict")
    res_422 = await client.post("/_test/validate", json={"count": "abc"})

    assert res_404.status_code == 404
    assert res_404.json()["error"] == {
        "code": "NOT_FOUND",
        "message": "Item missing",
        "details": None,
    }

    assert res_409.status_code == 409
    assert res_409.json()["error"]["code"] == "CONFLICT"
    assert res_409.json()["error"]["details"] == {"field": "slug"}

    assert res_422.status_code == 422
    assert res_422.json()["error"]["code"] == "VALIDATION_ERROR"
    assert isinstance(res_422.json()["error"]["details"], list)


async def test_unexpected_500_reports_to_cockpit(
    test_app: FastAPI,
    test_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: list[tuple[str, str, dict[str, Any]]] = []

    async def fake_send(ingest_url: str, ingest_key: str, payload: dict[str, Any]) -> None:
        captured.append((ingest_url, ingest_key, payload))

    monkeypatch.setattr(core_exceptions, "send_error_to_cockpit", fake_send)
    test_settings.COCKPIT_INGEST_URL = "http://localhost:8001"
    test_settings.COCKPIT_INGEST_KEY = "vs_test_key"

    @test_app.get("/_test/crash")
    async def route_crash() -> None:
        raise RuntimeError("Database exploded")

    transport = ASGITransport(app=test_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as crash_client:
        res = await crash_client.get("/_test/crash")

    await asyncio.sleep(0)

    assert res.status_code == 500
    assert res.json()["error"]["code"] == "INTERNAL_ERROR"
    assert len(captured) == 1
    assert captured[0][0] == "http://localhost:8001"
    assert captured[0][1] == "vs_test_key"
    assert captured[0][2]["error_type"] == "RuntimeError"
    assert "Database exploded" in captured[0][2]["message"]
