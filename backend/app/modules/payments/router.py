from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.deps import AuthenticatedUser, get_current_user, require_roles
from app.core.enums import UserRole
from app.modules.payments.gateways import build_payment_gateway
from app.modules.payments.models import PaymentStatus
from app.modules.payments.repository import PaymentRepository
from app.modules.payments.schemas import (
    PaymentInitiateRequest,
    PaymentInitiateResponse,
    PaymentListResponse,
    PaymentTransactionOut,
    PaymentVerifyRequest,
)
from app.modules.payments.service import PaymentService

router = APIRouter(prefix="/payments", tags=["Payments"])
admin_router = APIRouter(prefix="/admin/payments", tags=["Admin - Payments"])


def get_payment_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> PaymentService:
    gateway = build_payment_gateway(settings)
    return PaymentService(repo=PaymentRepository(db), gateway=gateway, settings=settings)


@router.post("/initiate", response_model=PaymentInitiateResponse)
async def initiate_payment(
    data: PaymentInitiateRequest,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[PaymentService, Depends(get_payment_service)],
) -> PaymentInitiateResponse:
    transaction, payment_url = await service.initiate_payment(current_user.id, data)
    return PaymentInitiateResponse(
        transaction=PaymentTransactionOut.model_validate(transaction),
        payment_url=payment_url,
    )


@router.post("/verify", response_model=PaymentTransactionOut)
async def verify_payment(
    data: PaymentVerifyRequest,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[PaymentService, Depends(get_payment_service)],
) -> PaymentTransactionOut:
    transaction = await service.verify_payment(
        user_id=current_user.id,
        authority=data.authority,
        callback_status=data.status,
    )
    return PaymentTransactionOut.model_validate(transaction)


@router.get("/my", response_model=PaymentListResponse)
async def list_my_payments(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    service: Annotated[PaymentService, Depends(get_payment_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaymentListResponse:
    items, total = await service.list_user_transactions(
        user_id=current_user.id,
        limit=limit,
        offset=offset,
    )
    return PaymentListResponse(
        items=[PaymentTransactionOut.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@admin_router.get("", response_model=PaymentListResponse)
async def list_all_payments(
    _admin: Annotated[AuthenticatedUser, Depends(require_roles(UserRole.ADMIN))],
    service: Annotated[PaymentService, Depends(get_payment_service)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    status: PaymentStatus | None = None,
) -> PaymentListResponse:
    items, total = await service.list_all_transactions(
        limit=limit,
        offset=offset,
        status=status,
    )
    return PaymentListResponse(
        items=[PaymentTransactionOut.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )
