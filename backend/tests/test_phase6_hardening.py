import logging
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.core.rate_limit import auth_rate_limiter
from app.db.base import Base
from app.db.session import get_db
from app.main import create_app


def test_settings_rejects_silent_sqlite_fallback():
    with pytest.raises(ValidationError, match="PostgreSQL DATABASE_URL is required"):
        Settings(database_url="sqlite:///./illegal.db", allow_sqlite_for_tests=False)


def test_settings_rejects_weak_secret_in_production():
    with pytest.raises(ValidationError, match="strong AUTH_SECRET_KEY"):
        Settings(
            app_env="production",
            database_url="postgresql+psycopg://u:p@localhost:5432/navicane",
            auth_secret_key="dev-only-change-in-production",
        )


def test_health_exposes_rate_limiter_mode_and_logs_exclude_secrets(caplog):
    auth_rate_limiter.reset()
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    app = create_app()
    app.dependency_overrides[get_db] = lambda: (db := TestingSessionLocal())
    try:
        with TestClient(app) as client:
            with caplog.at_level(logging.INFO, logger="navicane"):
                reg = client.post(
                    "/api/v1/auth/register",
                    json={"email": "sec@navicane.test", "password": "SuperSecretPassword123!", "role": "user"},
                )
                assert reg.status_code == 201
                health = client.get("/api/v1/health")
                assert health.status_code == 200
                assert health.json()["rate_limiter"]["mode"] in ("redis", "degraded_in_memory")
            assert "SuperSecretPassword123!" not in caplog.text
            assert reg.json()["token"] not in caplog.text
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
