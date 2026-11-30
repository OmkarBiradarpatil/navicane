from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db.models import Base, Device, User
from app.db.session import get_db
from app.events.adapter import device_event_adapter
from app.main import app


@pytest.fixture
def phase9_env(tmp_path: Path, monkeypatch):
    device_event_adapter.reset()
    db_file = tmp_path / "phase9_events.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("ALLOW_SQLITE_FOR_TESTS", "true")
    monkeypatch.setenv("APP_ENV", "test")
    get_settings.cache_clear()

    engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    try:
        yield client, TestingSessionLocal
    finally:
        app.dependency_overrides.clear()
        device_event_adapter.reset()


def _register_and_get_token(client: TestClient, email: str = "alice@navicane.test") -> tuple[str, str]:
    res = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "SecurePassword123!", "full_name": "Alice Cane", "role": "user"},
    )
    assert res.status_code == 201, res.text
    token = res.json()["token"]
    user_id = res.json()["user"]["id"]
    return token, user_id


def test_device_event_ingestion_valid_and_duplicate(phase9_env):
    client, _ = phase9_env
    token, _ = _register_and_get_token(client, "owner@navicane.test")
    headers = {"Authorization": f"Bearer {token}"}

    # Pair a device first
    pair_res = client.post("/api/v1/devices/pair", json={"device_identifier": "CANE-001", "label": "My Cane"}, headers=headers)
    assert pair_res.status_code in (200, 201)
    device_id = pair_res.json()["id"]

    # Ingest valid SENSOR_TELEMETRY
    telemetry_payload = {
        "v": 1,
        "type": "SENSOR_TELEMETRY",
        "seq": 101,
        "ts": 50000,
        "s": [
            {"id": "F", "cm": 120.5, "q": "OK", "h": "OK", "t": 49990},
            {"id": "L", "cm": 80.0, "q": "OK", "h": "OK", "t": 49995},
            {"id": "R", "cm": None, "q": "TO", "h": "OK", "t": 50000},
            {"id": "D", "cm": 95.0, "q": "OK", "h": "OK", "t": 50000},
        ],
    }
    res = client.post(f"/api/v1/devices/{device_id}/events", json=telemetry_payload, headers=headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["ok"] is True
    assert body["duplicate"] is False
    assert body["event_type"] == "SENSOR_TELEMETRY"
    assert body["seq"] == 101

    # Ingest duplicate of the same event -> returns duplicate=True
    dup_res = client.post(f"/api/v1/devices/{device_id}/events", json=telemetry_payload, headers=headers)
    assert dup_res.status_code == 200
    assert dup_res.json()["duplicate"] is True


def test_device_event_ingestion_rejects_sos_event(phase9_env):
    client, _ = phase9_env
    token, _ = _register_and_get_token(client, "sosowner@navicane.test")
    headers = {"Authorization": f"Bearer {token}"}

    pair_res = client.post("/api/v1/devices/pair", json={"device_identifier": "CANE-002"}, headers=headers)
    assert pair_res.status_code in (200, 201)
    device_id = pair_res.json()["id"]

    # SOS_EVENT must not be submitted to telemetry endpoint
    sos_payload = {"v": 1, "type": "SOS_EVENT", "seq": 1, "ts": 1000}
    res = client.post(f"/api/v1/devices/{device_id}/events", json=sos_payload, headers=headers)
    assert res.status_code == 400
    assert "Strict isolation rule" in res.json()["detail"]


def test_device_event_ingestion_idor_and_unauthorized(phase9_env):
    client, _ = phase9_env
    token1, _ = _register_and_get_token(client, "user1@navicane.test")
    token2, _ = _register_and_get_token(client, "user2@navicane.test")

    pair_res = client.post("/api/v1/devices/pair", json={"device_identifier": "CANE-003"}, headers={"Authorization": f"Bearer {token1}"})
    device_id = pair_res.json()["id"]

    payload = {"v": 1, "type": "ENVIRONMENT_STATE", "seq": 5, "ts": 1000, "state": "NORMAL"}

    # User 2 cannot post events for User 1's device
    idor_res = client.post(f"/api/v1/devices/{device_id}/events", json=payload, headers={"Authorization": f"Bearer {token2}"})
    assert idor_res.status_code == 403

    # Unauthenticated rejected
    unauth_res = client.post(f"/api/v1/devices/{device_id}/events", json=payload)
    assert unauth_res.status_code == 401
