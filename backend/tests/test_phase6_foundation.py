from datetime import datetime, timedelta, timezone
from pathlib import Path
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.base import Base
from app.db.models import ScheduledJobRecord
from app.db.session import get_db
from app.main import create_app
from app.sos.state_machine import can_dispatch_scheduled_update


@pytest.fixture()
def test_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    yield client, TestingSessionLocal
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_alembic_migration_executes_cleanly(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "alembic_test.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("ALLOW_SQLITE_FOR_TESTS", "true")
    get_settings.cache_clear()
    try:
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        assert db_file.exists()
    finally:
        get_settings.cache_clear()


def test_health_and_openapi(test_env):
    client, _ = test_env
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["ok"] is True

    spec = client.get("/api/v1/openapi.json")
    assert spec.status_code == 200
    assert "/api/v1/sos" in spec.json()["paths"]


def test_auth_device_caregiver_sos_lifecycle_and_idor(test_env):
    client, SessionLocal = test_env

    # Unauthenticated rejection
    assert client.get("/api/v1/me").status_code == 401

    # Register user, caregiver, outsider
    r_user = client.post(
        "/api/v1/auth/register",
        json={"email": "user@navicane.test", "password": "Password123!", "role": "user", "full_name": "Asha"},
    )
    assert r_user.status_code == 201
    user_token = r_user.json()["token"]

    r_cg = client.post(
        "/api/v1/auth/register",
        json={"email": "cg@navicane.test", "password": "Password123!", "role": "caregiver", "full_name": "Rohan"},
    )
    assert r_cg.status_code == 201
    cg_token = r_cg.json()["token"]

    r_out = client.post(
        "/api/v1/auth/register",
        json={"email": "outsider@navicane.test", "password": "Password123!", "role": "caregiver", "full_name": "Out"},
    )
    assert r_out.status_code == 201
    out_token = r_out.json()["token"]

    # Login check
    r_login = client.post("/api/v1/auth/login", json={"email": "user@navicane.test", "password": "Password123!"})
    assert r_login.status_code == 200
    assert client.post("/api/v1/auth/login", json={"email": "user@navicane.test", "password": "wrong"}).status_code == 401

    # Device pairing + ownership check + 501 hardware stub
    d1 = client.post(
        "/api/v1/devices/pair",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"device_identifier": "proto-cane-1", "label": "Cane 1"},
    )
    assert d1.status_code == 201
    device_id = d1.json()["id"]

    assert (
        client.post(
            "/api/v1/devices/pair",
            headers={"Authorization": f"Bearer {out_token}"},
            json={"device_identifier": "proto-cane-1"},
        ).status_code
        == 403
    )

    assert (
        client.post(
            f"/api/v1/devices/{device_id}/events",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code
        in (422, 501)
    )

    # Caregiver invite & accept
    inv = client.post(
        "/api/v1/caregivers/invitations",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"caregiver_email": "cg@navicane.test"},
    )
    assert inv.status_code == 201
    inv_id = inv.json()["id"]

    assert (
        client.post(
            f"/api/v1/caregivers/invitations/{inv_id}/accept",
            headers={"Authorization": f"Bearer {out_token}"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/caregivers/invitations/{inv_id}/accept",
            headers={"Authorization": f"Bearer {cg_token}"},
        ).status_code
        == 200
    )

    # Create SOS without location -> ACTIVE_WITH_DEGRADED_LOCATION + idempotency
    sos1 = client.post(
        "/api/v1/sos",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"device_id": device_id, "trigger_source": "app", "idempotency_key": "idem-key-1"},
    )
    assert sos1.status_code == 201
    assert sos1.json()["created"] is True
    session_id = sos1.json()["session"]["id"]
    assert sos1.json()["session"]["emergency_status"] == "ACTIVE_WITH_DEGRADED_LOCATION"
    assert sos1.json()["session"]["sharing_status"] == "ACTIVE"

    sos_dup = client.post(
        "/api/v1/sos",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"device_id": device_id, "trigger_source": "app", "idempotency_key": "idem-key-1"},
    )
    assert sos_dup.json()["created"] is False
    assert sos_dup.json()["session"]["id"] == session_id

    # Invalid coordinates rejected
    assert (
        client.post(
            f"/api/v1/sos/{session_id}/locations",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"latitude": 200.0, "longitude": 77.0},
        ).status_code
        == 400
    )

    # Stale location keeps ACTIVE_WITH_DEGRADED_LOCATION
    stale_time = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    stale_loc = client.post(
        f"/api/v1/sos/{session_id}/locations",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"latitude": 12.9716, "longitude": 77.5946, "captured_at": stale_time},
    )
    assert stale_loc.status_code == 201
    assert stale_loc.json()["freshness"] == "STALE"

    # Fresh location transitions to ACTIVE
    fresh_loc = client.post(
        f"/api/v1/sos/{session_id}/locations",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"latitude": 12.9716, "longitude": 77.5946, "accuracy_meters": 10.0},
    )
    assert fresh_loc.status_code == 201
    assert fresh_loc.json()["freshness"] == "FRESH"
    assert client.get(f"/api/v1/sos/{session_id}", headers={"Authorization": f"Bearer {cg_token}"}).json()["emergency_status"] == "ACTIVE"

    # IDOR checks
    assert client.get(f"/api/v1/sos/{session_id}", headers={"Authorization": f"Bearer {out_token}"}).status_code == 403
    assert client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {out_token}"}).status_code == 403

    # Authorized caregiver stops location sharing atomically & idempotently
    stop1 = client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {cg_token}"})
    assert stop1.status_code == 200
    assert stop1.json()["already_stopped"] is False
    assert stop1.json()["session"]["sharing_status"] == "STOPPED"
    # Emergency status is NOT falsely marked resolved when sharing stops
    assert stop1.json()["session"]["emergency_status"] == "ACTIVE"

    stop2 = client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {cg_token}"})
    assert stop2.status_code == 200
    assert stop2.json()["already_stopped"] is True

    # Verify scheduled jobs cancelled & pre-send guard blocks dispatch
    with SessionLocal() as db:
        assert can_dispatch_scheduled_update(db, session_id) is False
        pending = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == session_id, ScheduledJobRecord.status == "PENDING").count()
        assert pending == 0

    # Post-stop location rejected
    assert (
        client.post(
            f"/api/v1/sos/{session_id}/locations",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"latitude": 12.9716, "longitude": 77.5946},
        ).status_code
        == 409
    )
