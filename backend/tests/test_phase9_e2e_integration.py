"""
Phase 9 Master End-to-End System Integration Test.

Validates the full connected emergency workflow:
Physical SOS Event -> Mobile App Capture -> Backend Ingestion & Session Creation ->
Durable Delivery Scheduling -> Telegram Dispatch -> Location Cadence ->
Authorized Caregiver Termination -> Atomic Job Cancellation & Race Guard.
"""
from datetime import datetime, timezone
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db.models import (
    Base,
    CaregiverRelationship,
    Device,
    NotificationDelivery,
    ScheduledJobRecord,
    SOSSession,
    TelegramLink,
    User,
)
from app.db.session import get_db
from app.events.adapter import device_event_adapter
from app.main import app
from app.sos.state_machine import can_dispatch_scheduled_update, create_sos_session, stop_location_sharing
from app.telegram.dispatcher import dispatch_pending_deliveries_for_session


class FakeTelegramBotClient:
    """Mock Telegram client for isolated E2E workflow verification."""
    def __init__(self):
        self.sent_messages: list[dict] = []

    def is_configured(self) -> bool:
        return True

    def send_message(self, *, chat_id: str, text: str, reply_markup=None):
        self.sent_messages.append({"chat_id": chat_id, "text": text, "reply_markup": reply_markup})
        return {"ok": True, "result": {"message_id": 9999}}


@pytest.fixture
def e2e_env(tmp_path: Path, monkeypatch):
    device_event_adapter.reset()
    db_file = tmp_path / "phase9_e2e.db"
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


def test_complete_connected_emergency_workflow(e2e_env, monkeypatch):
    client, SessionLocal = e2e_env
    fake_bot = FakeTelegramBotClient()

    # Monkeypatch Telegram bot client in dispatcher
    monkeypatch.setattr("app.telegram.dispatcher.TelegramBotClient", lambda *args, **kwargs: fake_bot)

    # 1. User & Caregiver Registration & Linking
    res_user = client.post(
        "/api/v1/auth/register",
        json={"email": "cane_user@navicane.test", "password": "SecurePassword123!", "full_name": "Ravi User", "role": "user"},
    )
    assert res_user.status_code == 201
    user_token = res_user.json()["token"]
    user_id = res_user.json()["user"]["id"]
    user_headers = {"Authorization": f"Bearer {user_token}"}

    res_cg = client.post(
        "/api/v1/auth/register",
        json={"email": "caregiver@navicane.test", "password": "SecurePassword123!", "full_name": "Priya Caregiver", "role": "caregiver"},
    )
    assert res_cg.status_code == 201
    cg_token = res_cg.json()["token"]
    cg_id = res_cg.json()["user"]["id"]
    cg_headers = {"Authorization": f"Bearer {cg_token}"}

    # 2. Pair Device
    res_pair = client.post(
        "/api/v1/devices/pair",
        headers=user_headers,
        json={"device_identifier": "ESP32-STICK-9901", "label": "Ravi's Navicane"},
    )
    assert res_pair.status_code in (200, 201)
    device_id = res_pair.json()["id"]

    # 3. Create Caregiver Link with Telegram Chat ID
    with SessionLocal() as db:
        rel = CaregiverRelationship(
            user_id=user_id,
            caregiver_user_id=cg_id,
            status="active",
        )
        db.add(rel)
        db.flush()

        tg_link = TelegramLink(
            relationship_id=rel.id,
            caregiver_user_id=cg_id,
            telegram_user_id="tg_usr_12345",
            telegram_chat_id="tg_chat_8888",
            telegram_username="priya_cg",
            status="LINKED",
        )
        db.add(tg_link)
        db.commit()

    # 4. Simulate Mobile Ingestion of Physical BLE SOS_EVENT
    # Mobile captures GPS fix: 12.971598, 77.594562
    sos_payload = {
        "device_id": device_id,
        "trigger_source": "hardware_button",
        "idempotency_key": "ble-sos-seq-104-ts-998820",
        "location": {
            "latitude": 12.971598,
            "longitude": 77.594562,
            "accuracy_meters": 8.5,
            "source": "phone_gps",
        },
    }

    res_sos = client.post("/api/v1/sos", headers=user_headers, json=sos_payload)
    assert res_sos.status_code == 201, res_sos.text
    sos_data = res_sos.json()
    assert sos_data["created"] is True
    session_id = sos_data["session"]["id"]
    assert sos_data["session"]["emergency_status"] == "ACTIVE"
    assert sos_data["session"]["sharing_status"] == "ACTIVE"

    # 5. Verify Idempotent Deduplication (Resending exact same BLE eventId)
    res_sos_dup = client.post("/api/v1/sos", headers=user_headers, json=sos_payload)
    assert res_sos_dup.status_code in (200, 201)
    assert res_sos_dup.json()["created"] is False
    assert res_sos_dup.json()["session"]["id"] == session_id

    # 6. Verify Telegram Delivery Enqueued and Dispatched
    with SessionLocal() as db:
        deliveries = db.query(NotificationDelivery).filter(NotificationDelivery.session_id == session_id).all()
        assert len(deliveries) >= 1
        d = deliveries[0]
        assert d.channel.lower() == "telegram"

        # Dispatch pending delivery
        dispatched = dispatch_pending_deliveries_for_session(db, session_id=session_id, bot_client=fake_bot)
        assert len(dispatched) >= 1
        db.refresh(d)
        assert d.status == "SENT"
        assert len(fake_bot.sent_messages) >= 1
        sent_msg = fake_bot.sent_messages[0]
        assert "NAVICANE EMERGENCY ALERT" in sent_msg["text"]
        assert "12.971598" in sent_msg["text"]

    # 7. Mobile Periodic Location Update (POST /api/v1/sos/{session_id}/locations)
    res_loc = client.post(
        f"/api/v1/sos/{session_id}/locations",
        headers=user_headers,
        json={"latitude": 12.972100, "longitude": 77.595200, "accuracy_meters": 6.0},
    )
    assert res_loc.status_code in (200, 201)

    # 8. Verify Pre-Send Race Guard allows dispatch while ACTIVE
    with SessionLocal() as db:
        assert can_dispatch_scheduled_update(db, session_id) is True

    # 9. Caregiver Stops Location Sharing (POST /api/v1/sos/{session_id}/stop)
    # First: Unauthorized user attempt must be rejected with 403 Forbidden
    reg_unauth = client.post(
        "/api/v1/auth/register",
        json={"email": "attacker@example.com", "password": "Password123!", "full_name": "Attacker", "role": "caregiver"},
    )
    assert reg_unauth.status_code == 201
    unauth_token = reg_unauth.json()["token"]
    unauth_headers = {"Authorization": f"Bearer {unauth_token}"}
    res_unauth_stop = client.post(
        f"/api/v1/sos/{session_id}/stop",
        headers=unauth_headers,
        json={"reason": "Malicious stop attempt"},
    )
    assert res_unauth_stop.status_code == 403

    # Authorized caregiver stop
    res_stop = client.post(
        f"/api/v1/sos/{session_id}/stop",
        headers=cg_headers,
        json={"reason": "Caregiver reached location and verified safety"},
    )
    assert res_stop.status_code == 200
    stop_data = res_stop.json()
    assert stop_data["already_stopped"] is False
    assert stop_data["session"]["sharing_status"] == "STOPPED"
    # CRITICAL INVARIANT: Stopping location sharing must NOT resolve the emergency
    assert stop_data["session"]["emergency_status"] == "ACTIVE"

    # 10. Verify Atomic Stop Invariants:
    # a. Repeated stop is idempotent
    res_stop_again = client.post(
        f"/api/v1/sos/{session_id}/stop",
        headers=cg_headers,
        json={"reason": "Redundant stop call"},
    )
    assert res_stop_again.status_code == 200
    assert res_stop_again.json()["already_stopped"] is True
    assert res_stop_again.json()["session"]["sharing_status"] == "STOPPED"
    assert res_stop_again.json()["session"]["emergency_status"] == "ACTIVE"

    # b. Submitting locations to stopped session returns 409 Conflict
    res_loc_after_stop = client.post(
        f"/api/v1/sos/{session_id}/locations",
        headers=user_headers,
        json={"latitude": 12.973000, "longitude": 77.596000},
    )
    assert res_loc_after_stop.status_code == 409

    # c. Pre-Send Race Guard strictly denies any further cadence dispatch
    with SessionLocal() as db:
        assert can_dispatch_scheduled_update(db, session_id) is False

        # All scheduled jobs for this session must be CANCELLED
        pending_jobs = db.query(ScheduledJobRecord).filter(
            ScheduledJobRecord.session_id == session_id,
            ScheduledJobRecord.status == "PENDING"
        ).all()
        assert len(pending_jobs) == 0

    # 11. Dashboard Verification
    summary_res = client.get("/api/v1/dashboard/summary", headers=cg_headers)
    assert summary_res.status_code == 200
    summary = summary_res.json()
    assert summary["user"]["role"] == "caregiver"
    assert summary["active_sos_count"] == 0
    assert summary["active_sos"] is None
    assert summary["latest_sos"]["sharing_status"] == "STOPPED"
