from app.modules.notifications.models import NotificationLog, NotificationStatus
from app.modules.notifications.providers import SMSProvider
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.schemas import SMSProviderStatusOut


class NotificationService:
    def __init__(self, repo: NotificationRepository, provider: SMSProvider) -> None:
        self.repo = repo
        self.provider = provider

    async def send_sms(self, phone: str, message: str) -> NotificationLog:
        result = await self.provider.send_sms(phone=phone, message=message)
        log = NotificationLog(
            recipient_phone=phone,
            message=message,
            provider=self.provider.provider_name,
            status=result.status,
            external_id=result.external_id,
            error_detail=result.error_detail,
        )
        return await self.repo.create(log)

    async def list_logs(
        self,
        limit: int,
        offset: int,
        status: NotificationStatus | None = None,
    ) -> tuple[list[NotificationLog], int]:
        return await self.repo.list_logs(limit=limit, offset=offset, status=status)

    async def get_status(self) -> SMSProviderStatusOut:
        balance = await self.provider.get_balance()
        failed_count = await self.repo.count_failed()
        return SMSProviderStatusOut(
            provider=self.provider.provider_name,
            enabled=self.provider.provider_name != "disabled",
            balance=balance,
            recent_failed_count=failed_count,
        )
