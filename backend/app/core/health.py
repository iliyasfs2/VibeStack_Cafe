import asyncio
import hmac
from pathlib import Path
from typing import Annotated, Any, Literal

import psutil
from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Environment, Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import UnauthorizedError
from app.core.presence import PresenceStatsOut, get_presence_stats
from app.core.redis import get_redis
from app.modules.payments.gateways import build_payment_gateway

router = APIRouter(tags=["Health"])


class PublicHealthResponse(BaseModel):
    status: Literal["ok"]


class ServiceStatus(BaseModel):
    status: Literal["ok", "error"]


class SystemMetrics(BaseModel):
    cpu_percent: float = 0.0
    memory_percent: float
    memory_total_gb: float = 0.0
    disk_percent: float
    disk_total_gb: float = 0.0


class SMSHealthMetrics(BaseModel):
    provider: str
    enabled: bool
    balance: int | None
    recent_failed_count: int


class PaymentProbeMetrics(BaseModel):
    gateway: str
    status: Literal["ok", "error"]
    detail: str | None = None


class InternalHealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    environment: Environment
    active_modules: list[str]
    database: ServiceStatus
    redis: ServiceStatus
    system: SystemMetrics
    presence: PresenceStatsOut
    sms: SMSHealthMetrics | None = None
    payment: PaymentProbeMetrics


async def _run_synthetic_payment_probe(settings: Settings) -> PaymentProbeMetrics:
    gateway_name = settings.PAYMENT_GATEWAY.strip().lower() or "mock"
    try:
        gateway = build_payment_gateway(settings)
        if gateway_name == "mock":
            probe_result = await gateway.request_payment(
                amount_toman=1000,
                callback_url=f"{settings.APP_BASE_URL.rstrip('/')}/api/v1/payments/callback",
                description="VibeStack synthetic checkout probe",
            )
            if probe_result.success:
                return PaymentProbeMetrics(
                    gateway=gateway.gateway_name,
                    status="ok",
                    detail="Checkout flow ready",
                )
            return PaymentProbeMetrics(
                gateway=gateway.gateway_name,
                status="error",
                detail=probe_result.error_detail or "Synthetic payment probe failed",
            )

        if not settings.PAYMENT_MERCHANT_ID.strip():
            return PaymentProbeMetrics(
                gateway=gateway.gateway_name,
                status="error",
                detail="Missing payment merchant ID",
            )
        return PaymentProbeMetrics(
            gateway=gateway.gateway_name,
            status="ok",
            detail="Payment gateway configured",
        )
    except Exception as exc:
        return PaymentProbeMetrics(
            gateway=gateway_name,
            status="error",
            detail=str(exc),
        )


@router.get("/health", response_model=PublicHealthResponse)
async def public_health() -> PublicHealthResponse:
    return PublicHealthResponse(status="ok")


@router.get("/internal/health", response_model=InternalHealthResponse)
async def internal_health(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    db: Annotated[AsyncSession, Depends(get_db)],
    redis: Annotated[Redis, Depends(get_redis)],
    x_monitor_token: Annotated[str | None, Header(alias="X-Monitor-Token")] = None,
) -> InternalHealthResponse:
    if not x_monitor_token or not hmac.compare_digest(x_monitor_token, settings.MONITOR_TOKEN):
        raise UnauthorizedError("Invalid monitor token")

    db_status: Literal["ok", "error"] = "ok"
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"

    redis_status: Literal["ok", "error"] = "ok"
    try:
        async with asyncio.timeout(0.35):
            pong = await redis.ping()
            if not pong:
                redis_status = "error"
    except Exception:
        redis_status = "error"

    presence_stats = await get_presence_stats(redis)

    vm = psutil.virtual_memory()
    memory_percent = vm.percent
    memory_total_gb = round(vm.total / (1024**3), 1)
    disk_anchor = Path.cwd().anchor or "/"
    du = psutil.disk_usage(disk_anchor)
    disk_percent = du.percent
    disk_total_gb = round(du.total / (1024**3), 1)
    cpu_percent = round(min(100.0, max(0.0, float(psutil.cpu_percent(interval=None)))), 1)

    sms_metrics: SMSHealthMetrics | None = None
    sms_hook: Any = getattr(request.app.state, "sms_health_hook", None)
    if sms_hook is not None:
        try:
            raw_sms = await sms_hook(db, settings)
            if raw_sms is not None:
                sms_metrics = SMSHealthMetrics.model_validate(raw_sms)
        except Exception:
            sms_metrics = None

    payment_probe = await _run_synthetic_payment_probe(settings)

    raw_modules: Any = getattr(request.app.state, "active_modules", [])
    active_modules = [str(m) for m in raw_modules] if isinstance(raw_modules, list) else []

    overall: Literal["ok", "degraded"] = (
        "ok" if db_status == "ok" and redis_status == "ok" else "degraded"
    )

    return InternalHealthResponse(
        status=overall,
        environment=settings.ENVIRONMENT,
        active_modules=active_modules,
        database=ServiceStatus(status=db_status),
        redis=ServiceStatus(status=redis_status),
        system=SystemMetrics(
            cpu_percent=cpu_percent,
            memory_percent=memory_percent,
            memory_total_gb=memory_total_gb,
            disk_percent=disk_percent,
            disk_total_gb=disk_total_gb,
        ),
        presence=presence_stats,
        sms=sms_metrics,
        payment=payment_probe,
    )
