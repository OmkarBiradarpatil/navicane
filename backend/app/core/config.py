from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "NAVICANE API"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"

    database_url: str = "postgresql+psycopg://navicane:navicane@localhost:5432/navicane"
    allow_sqlite_for_tests: bool = False
    redis_url: str = "redis://localhost:6379/0"

    auth_secret_key: str = "dev-only-change-in-production"
    access_token_expire_minutes: int = 60 * 24 * 7

    sos_update_interval_minutes: int = 10
    location_freshness_seconds: int = 120

    # Phase 7 — Telegram Bot API (₹0 official Bot API)
    telegram_enabled: bool = False
    telegram_bot_token: str = ""
    telegram_bot_username: str = ""
    telegram_webhook_secret: str = ""
    telegram_webhook_url: str = ""
    telegram_mode: str = "webhook"  # "webhook" | "polling"
    telegram_linking_ttl_minutes: int = 10

    # Phase 8 — Data Retention and Privacy Policy
    location_retention_days: int = 90
    expired_token_cleanup_hours: int = 24

    @model_validator(mode="after")
    def validate_security_and_db(self) -> "Settings":
        if not self.database_url.startswith(("postgresql://", "postgresql+psycopg://")):
            if not self.allow_sqlite_for_tests:
                raise ValueError(
                    "PostgreSQL DATABASE_URL is required (set ALLOW_SQLITE_FOR_TESTS=true only for isolated tests)."
                )
        if self.app_env == "production":
            if self.auth_secret_key == "dev-only-change-in-production" or len(self.auth_secret_key) < 32:
                raise ValueError("Production requires a strong AUTH_SECRET_KEY (>= 32 chars).")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
