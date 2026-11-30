from dataclasses import dataclass
from typing import Protocol
from uuid import uuid4

import httpx

from app.core.config import Settings


@dataclass
class GatewayRequestResult:
    success: bool
    authority: str | None = None
    payment_url: str | None = None
    error_detail: str | None = None


@dataclass
class GatewayVerifyResult:
    success: bool
    ref_id: str | None = None
    error_detail: str | None = None


class PaymentGateway(Protocol):
    gateway_name: str

    async def request_payment(
        self,
        amount_toman: int,
        callback_url: str,
        description: str,
    ) -> GatewayRequestResult: ...

    async def verify_payment(
        self,
        authority: str,
        amount_toman: int,
    ) -> GatewayVerifyResult: ...

    def build_payment_url(self, authority: str) -> str: ...


class MockPaymentGateway:
    gateway_name = "mock"

    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")

    def build_payment_url(self, authority: str) -> str:
        return f"{self.base_url}/mock-gateway/pay/{authority}"

    async def request_payment(
        self,
        amount_toman: int,
        callback_url: str,
        description: str,
    ) -> GatewayRequestResult:
        _ = (amount_toman, callback_url, description)
        authority = f"MOCK-{uuid4().hex[:16]}"
        return GatewayRequestResult(
            success=True,
            authority=authority,
            payment_url=self.build_payment_url(authority),
        )

    async def verify_payment(
        self,
        authority: str,
        amount_toman: int,
    ) -> GatewayVerifyResult:
        _ = amount_toman
        if authority.startswith("MOCK-FAIL"):
            return GatewayVerifyResult(success=False, error_detail="Mock verification declined")
        return GatewayVerifyResult(success=True, ref_id=f"REF-{authority[-8:]}")


class ZarinpalGateway:
    gateway_name = "zarinpal"

    def __init__(self, merchant_id: str, sandbox: bool = True) -> None:
        self.merchant_id = merchant_id
        host = "sandbox.zarinpal.com" if sandbox else "payment.zarinpal.com"
        self.api_base = f"https://{host}/pg/v4/payment"
        self.startpay_base = f"https://{host}/pg/StartPay"

    def build_payment_url(self, authority: str) -> str:
        return f"{self.startpay_base}/{authority}"

    async def request_payment(
        self,
        amount_toman: int,
        callback_url: str,
        description: str,
    ) -> GatewayRequestResult:
        if not self.merchant_id:
            return GatewayRequestResult(
                success=False,
                error_detail="Missing payment merchant ID",
            )

        payload = {
            "merchant_id": self.merchant_id,
            "amount": amount_toman * 10,
            "callback_url": callback_url,
            "description": description,
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(f"{self.api_base}/request.json", json=payload)
                response.raise_for_status()
                data = response.json().get("data") or {}
                if data.get("code") == 100 and data.get("authority"):
                    authority = str(data["authority"])
                    return GatewayRequestResult(
                        success=True,
                        authority=authority,
                        payment_url=self.build_payment_url(authority),
                    )
                return GatewayRequestResult(
                    success=False,
                    error_detail=f"Gateway error code: {data.get('code')}",
                )
        except Exception as exc:
            return GatewayRequestResult(success=False, error_detail=str(exc))

    async def verify_payment(
        self,
        authority: str,
        amount_toman: int,
    ) -> GatewayVerifyResult:
        if not self.merchant_id:
            return GatewayVerifyResult(
                success=False,
                error_detail="Missing payment merchant ID",
            )

        payload = {
            "merchant_id": self.merchant_id,
            "amount": amount_toman * 10,
            "authority": authority,
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(f"{self.api_base}/verify.json", json=payload)
                response.raise_for_status()
                data = response.json().get("data") or {}
                if data.get("code") in (100, 101):
                    return GatewayVerifyResult(
                        success=True,
                        ref_id=str(data.get("ref_id", "")),
                    )
                return GatewayVerifyResult(
                    success=False,
                    error_detail=f"Gateway verify failed: {data.get('code')}",
                )
        except Exception as exc:
            return GatewayVerifyResult(success=False, error_detail=str(exc))


def build_payment_gateway(settings: Settings) -> PaymentGateway:
    gateway = settings.PAYMENT_GATEWAY.strip().lower()
    if gateway == "mock":
        return MockPaymentGateway(base_url=settings.APP_BASE_URL)
    if gateway == "zarinpal":
        return ZarinpalGateway(
            merchant_id=settings.PAYMENT_MERCHANT_ID,
            sandbox=settings.PAYMENT_SANDBOX,
        )
    raise ValueError(f"Unsupported payment gateway: {settings.PAYMENT_GATEWAY}")
