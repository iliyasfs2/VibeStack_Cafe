from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import Settings
from app.modules.notifications.models import NotificationStatus


@dataclass
class SMSDeliveryResult:
    status: NotificationStatus
    external_id: str | None = None
    error_detail: str | None = None


class SMSProvider(Protocol):
    provider_name: str

    async def send_sms(self, phone: str, message: str) -> SMSDeliveryResult: ...

    async def get_balance(self) -> int | None: ...


class DisabledSMSProvider:
    provider_name = "disabled"

    async def send_sms(self, phone: str, message: str) -> SMSDeliveryResult:
        return SMSDeliveryResult(status=NotificationStatus.SKIPPED)

    async def get_balance(self) -> int | None:
        return None


class ConsoleSMSProvider:
    provider_name = "console"

    def __init__(self) -> None:
        self.sent_messages: list[tuple[str, str]] = []

    async def send_sms(self, phone: str, message: str) -> SMSDeliveryResult:
        self.sent_messages.append((phone, message))
        return SMSDeliveryResult(
            status=NotificationStatus.SENT,
            external_id=f"console-{len(self.sent_messages)}",
        )

    async def get_balance(self) -> int | None:
        return 100000


class KavenegarSMSProvider:
    provider_name = "kavenegar"

    def __init__(self, api_key: str, sender: str) -> None:
        self.api_key = api_key
        self.sender = sender
        self.base_url = f"https://api.kavenegar.com/v1/{api_key}"

    async def send_sms(self, phone: str, message: str) -> SMSDeliveryResult:
        if not self.api_key:
            return SMSDeliveryResult(
                status=NotificationStatus.FAILED,
                error_detail="Missing SMS API key",
            )

        payload: dict[str, str] = {"receptor": phone, "message": message}
        if self.sender:
            payload["sender"] = self.sender

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(f"{self.base_url}/sms/send.json", data=payload)
                response.raise_for_status()
                body = response.json()
                entries = body.get("entries") or []
                message_id = str(entries[0]["messageid"]) if entries else None
                return SMSDeliveryResult(
                    status=NotificationStatus.SENT,
                    external_id=message_id,
                )
        except Exception as exc:
            return SMSDeliveryResult(
                status=NotificationStatus.FAILED,
                error_detail=str(exc),
            )

    async def get_balance(self) -> int | None:
        if not self.api_key:
            return None
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.get(f"{self.base_url}/account/info.json")
                response.raise_for_status()
                body = response.json()
                entries = body.get("entries") or {}
                remain = entries.get("remaincredit")
                return int(remain) if remain is not None else None
        except Exception:
            return None


def build_sms_provider(settings: Settings) -> SMSProvider:
    provider = settings.SMS_PROVIDER.strip().lower()
    if provider == "disabled":
        return DisabledSMSProvider()
    if provider == "console":
        return ConsoleSMSProvider()
    if provider == "kavenegar":
        return KavenegarSMSProvider(api_key=settings.SMS_API_KEY, sender=settings.SMS_SENDER)
    raise ValueError(f"Unsupported SMS provider: {settings.SMS_PROVIDER}")
