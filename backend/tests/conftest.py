import os
import pytest
from app.core.config import get_settings


@pytest.fixture(autouse=True)
def test_environment_isolation(monkeypatch):
    """Ensure tests run isolated from local production or developer .env files."""
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("ALLOW_SQLITE_FOR_TESTS", "true")
    monkeypatch.setenv("TELEGRAM_ENABLED", "false")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
