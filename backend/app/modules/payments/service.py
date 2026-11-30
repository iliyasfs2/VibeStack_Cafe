from uuid import UUID

from app.core.config import Settings
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
)
from app.modules.payments.gateways import PaymentGateway
from app.modules.payments.models import PaymentStatus, PaymentTransaction
from app.modules.payments.repository import PaymentRepository
from app.modules.payments.schemas import PaymentInitiateRequest


class PaymentService:
    def __init__(
        self,
        repo: PaymentRepository,
        gateway: PaymentGateway,
        settings: Settings,
    ) -> None:
        self.repo = repo
        self.gateway = gateway
        self.settings = settings

    async def initiate_payment(
        self,
        user_id: UUID,
        data: PaymentInitiateRequest,
    ) -> tuple[PaymentTransaction, str]:
        existing = await self.repo.get_by_idempotency_key(data.idempotency_key)
        if existing:
            if existing.user_id != user_id:
                raise ConflictError("Idempotency key already used")
            if not existing.authority:
                raise BadRequestError("Existing payment cannot be resumed")
            return existing, self.gateway.build_payment_url(existing.authority)

        default_callback = (
            f"{self.settings.APP_BASE_URL.rstrip('/')}"
            f"{self.settings.API_V1_PREFIX}/payments/callback"
        )
        callback_url = data.callback_url or default_callback
        result = await self.gateway.request_payment(
            amount_toman=data.amount_toman,
            callback_url=callback_url,
            description=data.description,
        )
        if not result.success or not result.authority or not result.payment_url:
            raise BadRequestError(result.error_detail or "Failed to initiate payment")

        transaction = PaymentTransaction(
            user_id=user_id,
            amount_toman=data.amount_toman,
            description=data.description,
            gateway=self.gateway.gateway_name,
            authority=result.authority,
            status=PaymentStatus.PENDING,
            idempotency_key=data.idempotency_key,
            reference_type=data.reference_type,
            reference_id=data.reference_id,
        )
        saved = await self.repo.create(transaction)
        return saved, result.payment_url

    async def verify_payment(
        self,
        user_id: UUID,
        authority: str,
        callback_status: str,
    ) -> PaymentTransaction:
        transaction = await self.repo.get_by_authority(authority)
        if not transaction:
            raise NotFoundError("Payment transaction not found")

        if transaction.user_id != user_id:
            raise ForbiddenError("Cannot verify another user's transaction")

        if transaction.status != PaymentStatus.PENDING:
            return transaction

        if callback_status.upper() != "OK":
            transaction.status = PaymentStatus.FAILED
            transaction.error_detail = "Payment canceled by user"
            return await self.repo.save(transaction)

        if not transaction.authority:
            raise BadRequestError("Missing transaction authority")

        verify_result = await self.gateway.verify_payment(
            authority=transaction.authority,
            amount_toman=transaction.amount_toman,
        )
        if verify_result.success:
            transaction.status = PaymentStatus.PAID
            transaction.ref_id = verify_result.ref_id
        else:
            transaction.status = PaymentStatus.FAILED
            transaction.error_detail = verify_result.error_detail

        return await self.repo.save(transaction)

    async def list_user_transactions(
        self,
        user_id: UUID,
        limit: int,
        offset: int,
    ) -> tuple[list[PaymentTransaction], int]:
        return await self.repo.list_transactions(limit=limit, offset=offset, user_id=user_id)

    async def list_all_transactions(
        self,
        limit: int,
        offset: int,
        status: PaymentStatus | None = None,
    ) -> tuple[list[PaymentTransaction], int]:
        return await self.repo.list_transactions(limit=limit, offset=offset, status=status)
