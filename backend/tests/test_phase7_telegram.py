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
from app.core.rate_limit import auth_rate_limiter
from app.db.base import Base
from app.db.models import AuditEvent, NotificationDelivery, ScheduledJobRecord, TelegramLink, TelegramLinkToken
from app.db.session import get_db
from app.jobs.scheduler import claim_due_jobs, process_claimed_job
from app.main import create_app
from app.telegram.dispatcher import dispatch_pending_deliveries_for_session
from app.telegram.handlers import process_telegram_update


class FakeTelegramClient:
    """Controlled external Telegram Bot API boundary stub for deterministic tests."""

    def __init__(self, *, should_fail: bool = False, error_category: str = "telegram_http_502"):
        self.should_fail = should_fail
        self.error_category = error_category
        self.sent_messages: list[dict] = []
        self.callback_answers: list[dict] = []
        self._seq = 100

    def is_configured(self) -> bool:
        return True

    def send_message(self, *, chat_id: str, text: str, reply_markup=None) -> dict:
        if self.should_fail:
            return {"ok": False, "error_category": self.error_category, "description": "Simulated Telegram failure"}
        self._seq += 1
        self.sent_messages.append({"chat_id": chat_id, "text": text, "reply_markup": reply_markup, "message_id": self._seq})
        return {"ok": True, "result": {"message_id": self._seq}}

    def answer_callback_query(self, *, callback_query_id: str, text: str = "") -> dict:
        self.callback_answers.append({"id": callback_query_id, "text": text})
        return {"ok": True, "result": True}


@pytest.fixture()
def phase7_env(monkeypatch):
    auth_rate_limiter.reset()
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "test-webhook-secret-xyz")
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "navicane_test_bot")
    get_settings.cache_clear()

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    app = create_app()
    app.dependency_overrides[get_db] = lambda: (db := TestingSessionLocal())

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, TestingSessionLocal
    app.dependency_overrides.clear()
    auth_rate_limiter.reset()
    get_settings.cache_clear()
    Base.metadata.drop_all(bind=engine)


def _setup_linked_pair(client, SessionLocal, bot_client):
    u_tok = client.post("/api/v1/auth/register", json={"email": "u7@navicane.test", "password": "Password123!", "role": "user", "full_name": "Asha"}).json()["token"]
    cg_tok = client.post("/api/v1/auth/register", json={"email": "cg7@navicane.test", "password": "Password123!", "role": "caregiver", "full_name": "Rohan"}).json()["token"]
    out_tok = client.post("/api/v1/auth/register", json={"email": "out7@navicane.test", "password": "Password123!", "role": "caregiver"}).json()["token"]

    inv_id = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {u_tok}"}, json={"caregiver_email": "cg7@navicane.test"}).json()["id"]
    client.post(f"/api/v1/caregivers/invitations/{inv_id}/accept", headers={"Authorization": f"Bearer {cg_tok}"})
    rel_id = client.get("/api/v1/caregivers", headers={"Authorization": f"Bearer {u_tok}"}).json()["caregivers"][0]["link_id"]

    link_res = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u_tok}"}, json={"relationship_id": rel_id})
    assert link_res.status_code == 201
    raw_code = link_res.json()["linking_code"]

    with SessionLocal() as db:
        res = process_telegram_update(
            db,
            update={
                "update_id": 1001,
                "message": {"text": f"/start {raw_code}", "from": {"id": 55501, "username": "rohan_cg"}, "chat": {"id": 55501}},
            },
            bot_client=bot_client,
        )
        assert res["ok"] is True and res["linked"] is True

    return u_tok, cg_tok, out_tok, rel_id, raw_code


def test_alembic_0004_migration(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "phase7_alembic.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("ALLOW_SQLITE_FOR_TESTS", "true")
    get_settings.cache_clear()
    try:
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        assert db_file.exists()
    finally:
        get_settings.cache_clear()


def test_telegram_linking_security_expiry_replay_and_revocation(phase7_env):
    client, SessionLocal = phase7_env
    bot = FakeTelegramClient()
    u_tok, cg_tok, out_tok, rel_id, raw_code = _setup_linked_pair(client, SessionLocal, bot)

    # Wrong owner cannot generate link token
    assert client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {out_tok}"}, json={"relationship_id": rel_id}).status_code == 403

    # Replay of consumed token rejected
    with SessionLocal() as db:
        replay = process_telegram_update(
            db,
            update={"update_id": 1002, "message": {"text": f"/start {raw_code}", "from": {"id": 55501}, "chat": {"id": 55501}}},
            bot_client=bot,
        )
        assert replay["ok"] is False

        # Duplicate update_id rejected idempotently
        dup_upd = process_telegram_update(
            db,
            update={"update_id": 1002, "message": {"text": "/help", "from": {"id": 55501}, "chat": {"id": 55501}}},
            bot_client=bot,
        )
        assert dup_upd["duplicate"] is True

    # Unrelated Telegram user cannot bind to a new token for a different user
    u2_tok = client.post("/api/v1/auth/register", json={"email": "u2@navicane.test", "password": "Password123!", "role": "user"}).json()["token"]
    inv2 = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {u2_tok}"}, json={"caregiver_email": "out7@navicane.test"}).json()["id"]
    client.post(f"/api/v1/caregivers/invitations/{inv2}/accept", headers={"Authorization": f"Bearer {out_tok}"})
    rel2 = client.get("/api/v1/caregivers", headers={"Authorization": f"Bearer {u2_tok}"}).json()["caregivers"][0]["link_id"]
    code2 = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u2_tok}"}, json={"relationship_id": rel2}).json()["linking_code"]

    with SessionLocal() as db:
        conflict = process_telegram_update(
            db,
            update={"update_id": 1003, "message": {"text": f"/start {code2}", "from": {"id": 55501}, "chat": {"id": 55501}}},
            bot_client=bot,
        )
        assert conflict["ok"] is False

        # Expired token rejected
        code3 = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u2_tok}"}, json={"relationship_id": rel2}).json()["linking_code"]
        tok_row = db.query(TelegramLinkToken).filter(TelegramLinkToken.relationship_id == rel2, TelegramLinkToken.status == "LINK_PENDING").first()
        tok_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
        exp_res = process_telegram_update(
            db,
            update={"update_id": 1004, "message": {"text": f"/start {code3}", "from": {"id": 99999}, "chat": {"id": 99999}}},
            bot_client=bot,
        )
        assert exp_res["ok"] is False

    # Unlink & Revoke
    assert client.post(f"/api/v1/telegram/unlink/{rel_id}", headers={"Authorization": f"Bearer {u_tok}"}).status_code == 200
    with SessionLocal() as db:
        tg_link = db.query(TelegramLink).filter(TelegramLink.relationship_id == rel_id).first()
        assert tg_link.status == "UNLINKED"

    # Relink then revoke caregiver -> TelegramLink immediately REVOKED
    code_relink = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u_tok}"}, json={"relationship_id": rel_id}).json()["linking_code"]
    with SessionLocal() as db:
        process_telegram_update(
            db,
            update={"update_id": 1005, "message": {"text": f"/start {code_relink}", "from": {"id": 55501}, "chat": {"id": 55501}}},
            bot_client=bot,
        )
    assert client.post(f"/api/v1/caregivers/{rel_id}/revoke", headers={"Authorization": f"Bearer {u_tok}"}).status_code == 200
    with SessionLocal() as db:
        tg_link = db.query(TelegramLink).filter(TelegramLink.relationship_id == rel_id).first()
        assert tg_link.status == "REVOKED"


def test_telegram_webhook_auth_notifications_and_stop_update_race(phase7_env):
    client, SessionLocal = phase7_env
    bot = FakeTelegramClient()
    u_tok, cg_tok, _, rel_id, _ = _setup_linked_pair(client, SessionLocal, bot)

    # Webhook secret validation
    assert client.post("/api/v1/telegram/webhook", json={"update_id": 2000}).status_code == 401
    assert client.post("/api/v1/telegram/webhook", headers={"X-Telegram-Bot-Api-Secret-Token": "wrong"}, json={"update_id": 2000}).status_code == 401
    wh_ok = client.post(
        "/api/v1/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret-xyz"},
        json={"update_id": 2001, "message": {"text": "/help", "from": {"id": 55501}, "chat": {"id": 55501}}},
    )
    assert wh_ok.status_code == 200

    # Create SOS without location -> sends unavailable location alert
    sos = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {u_tok}"}, json={"idempotency_key": "p7-sos-1"}).json()["session"]
    sid = sos["id"]

    with SessionLocal() as db:
        sent = dispatch_pending_deliveries_for_session(db, session_id=sid, bot_client=bot)
        assert len(sent) == 1
        assert sent[0].status == "SENT"
        assert sent[0].provider_ref is not None
        assert "Location is currently unavailable." in bot.sent_messages[-1]["text"]

    # Unauthorized Telegram user cannot run /status, /location, /stop or forged callback
    with SessionLocal() as db:
        unauth_cmd = process_telegram_update(
            db,
            update={"update_id": 2002, "message": {"text": "/status", "from": {"id": 77777}, "chat": {"id": 77777}}},
            bot_client=bot,
        )
        assert unauth_cmd["ok"] is False
        forged_cb = process_telegram_update(
            db,
            update={"update_id": 2003, "callback_query": {"id": "cb1", "data": f"stop:{sid}", "from": {"id": 77777}, "message": {"chat": {"id": 77777}}}},
            bot_client=bot,
        )
        assert forged_cb["ok"] is False

    # Submit stale location and test /location
    stale_time = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    client.post(
        f"/api/v1/sos/{sid}/locations",
        headers={"Authorization": f"Bearer {u_tok}"},
        json={"latitude": 12.9716, "longitude": 77.5946, "captured_at": stale_time},
    )
    with SessionLocal() as db:
        loc_cmd = process_telegram_update(
            db,
            update={"update_id": 2004, "message": {"text": "/location", "from": {"id": 55501}, "chat": {"id": 55501}}},
            bot_client=bot,
        )
        assert loc_cmd["ok"] is True
        assert "STALE" in bot.sent_messages[-1]["text"]

    # STOP / UPDATE RACE:
    # 1) Claim due scheduled job BEFORE Telegram inline stop commits
    with SessionLocal() as db:
        job = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == sid, ScheduledJobRecord.status == "PENDING").first()
        job.run_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()
        claimed = claim_due_jobs(db, worker_id="race-worker")
        assert len(claimed) == 1
        claimed_job_id = claimed[0].id

        # 2) Authorized caregiver presses inline "Stop location sharing"
        stop_cb = process_telegram_update(
            db,
            update={
                "update_id": 2005,
                "callback_query": {"id": "cb-stop", "data": f"stop:{sid}", "from": {"id": 55501}, "message": {"chat": {"id": 55501}}},
            },
            bot_client=bot,
        )
        assert stop_cb["ok"] is True and stop_cb["action"] == "stop"

        # 3) Claimed job resumes -> MUST refuse to send and record JOB_CANCELLED_ON_STOP
        before_sent_count = len(bot.sent_messages)
        race_res = process_claimed_job(db, job_id=claimed_job_id, worker_id="race-worker")
        assert race_res["processed"] is False
        assert race_res["reason"] == "sharing_stopped"
        assert len(bot.sent_messages) == before_sent_count
        assert db.query(AuditEvent).filter(AuditEvent.action == "JOB_CANCELLED_ON_STOP").first() is not None

    # Dashboard summary reflects canonical stopped sharing & preserved emergency status
    summary = client.get("/api/v1/dashboard/summary", headers={"Authorization": f"Bearer {u_tok}"}).json()
    assert summary["telegram_linked_count"] == 1
    assert summary["latest_sos"]["sharing_status"] == "STOPPED"
    assert summary["latest_sos"]["emergency_status"] == "ACTIVE_WITH_DEGRADED_LOCATION"


def test_telegram_api_failure_records_failed_delivery_without_resolving_sos(phase7_env):
    client, SessionLocal = phase7_env
    ok_bot = FakeTelegramClient()
    fail_bot = FakeTelegramClient(should_fail=True, error_category="telegram_http_502")
    u_tok, _, _, _, _ = _setup_linked_pair(client, SessionLocal, ok_bot)

    sos = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {u_tok}"}, json={"idempotency_key": "p7-fail-1"}).json()["session"]
    with SessionLocal() as db:
        res = dispatch_pending_deliveries_for_session(db, session_id=sos["id"], bot_client=fail_bot)
        assert res[0].status == "FAILED"
        assert res[0].error_category == "telegram_http_502"

    # SOS remains active even when Telegram fails
    sos_after = client.get(f"/api/v1/sos/{sos['id']}", headers={"Authorization": f"Bearer {u_tok}"}).json()
    assert sos_after["sharing_status"] == "ACTIVE"
