from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "NAVICANE API"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"

    database_url: str = "postgresql+psycopg://navicane:navicane@localhost:5432/navicane"
    redis_url: str = "redis://localhost:6379/0"

    auth_secret_key: str = "dev-only-change-in-production"
    access_token_expire_minutes: int = 60 * 24 * 7

    sos_update_interval_minutes: int = 10
    location_freshness_seconds: int = 120


@lru_cache
def get_settings() -> Settings:
    return Settings()
