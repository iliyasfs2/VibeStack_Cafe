from enum import StrEnum
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Environment(StrEnum):
    DEVELOPMENT = "development"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"


class SameSitePolicy(StrEnum):
    LAX = "lax"
    STRICT = "strict"
    NONE = "none"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "VibeStack API"
    ENVIRONMENT: Environment = Environment.DEVELOPMENT
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/vibestack"
    REDIS_URL: str = "redis://localhost:6379/0"

    JWT_SECRET_KEY: str = "dev-secret-key-change-in-production-at-least-32-chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: SameSitePolicy = SameSitePolicy.LAX
    CORS_ORIGINS: list[str] = ["http://localhost:3000"]

    MONITOR_TOKEN: str = "dev-monitor-token"
    RATE_LIMIT_DEFAULT_REQUESTS: int = 60
    RATE_LIMIT_DEFAULT_WINDOW_SECONDS: int = 60

    APP_BASE_URL: str = "http://localhost:8000"

    MEDIA_DIR: str = "uploads"
    MEDIA_URL_PREFIX: str = "/uploads"
    MEDIA_MAX_BYTES: int = 5 * 1024 * 1024
    MEDIA_MAX_DIMENSION: int = 1920
    MEDIA_WEBP_QUALITY: int = 82

    SMS_PROVIDER: str = "console"
    SMS_API_KEY: str = ""
    SMS_SENDER: str = ""

    PAYMENT_GATEWAY: str = "mock"
    PAYMENT_MERCHANT_ID: str = ""
    PAYMENT_SANDBOX: bool = True

    COCKPIT_INGEST_URL: str = ""
    COCKPIT_INGEST_KEY: str = ""

    ENABLE_AUTO_BACKUP: bool = False
    BACKUP_INTERVAL_HOURS: int = 24
    BACKUP_RETENTION_COUNT: int = 14
    BACKUP_DIR: str = "backups"

    def validate_production_readiness(self) -> list[str]:
        issues: list[str] = []
        if self.DATABASE_URL.startswith("sqlite"):
            issues.append("DATABASE_URL must use PostgreSQL in production (not sqlite)")
        if self.REDIS_URL.startswith("memory://"):
            issues.append("REDIS_URL must point to a real Redis server in production")
        if not self.COOKIE_SECURE:
            issues.append("COOKIE_SECURE must be true in production")
        if any(
            origin.startswith("http://") and "localhost" not in origin and "127.0.0.1" not in origin
            for origin in self.CORS_ORIGINS
        ):
            issues.append("CORS_ORIGINS should use HTTPS origins in production")
        if any("localhost" in origin or "127.0.0.1" in origin for origin in self.CORS_ORIGINS):
            issues.append("CORS_ORIGINS must not contain localhost in production")
        if "change-this" in self.JWT_SECRET_KEY or "dev-secret" in self.JWT_SECRET_KEY:
            issues.append("JWT_SECRET_KEY must be replaced with a secure random secret")
        if self.MONITOR_TOKEN in {"dev-monitor-token", "change-this-monitor-token", ""}:
            issues.append("MONITOR_TOKEN must be replaced with a secure random token")
        return issues

    def enforce_production_security(self) -> None:
        if self.ENVIRONMENT == Environment.PRODUCTION:
            issues = self.validate_production_readiness()
            if issues:
                raise ValueError(f"Insecure production configuration: {'; '.join(issues)}")


@lru_cache
def get_settings() -> Settings:
    return Settings()
