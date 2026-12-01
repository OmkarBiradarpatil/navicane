from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.rate_limit import auth_rate_limiter
from app.db.base import Base
from app.db.models import NotificationDelivery, ScheduledJobRecord
from app.db.session import get_db
from app.jobs.scheduler import claim_due_jobs, process_claimed_job
from app.main import create_app
from app.telegram.dispatcher import dispatch_pending_deliveries_for_session
from app.telegram.handlers import process_telegram_update


class MultiCaregiverFakeBot:
    def __init__(self, fail_chat_id: str | None = None):
        self.fail_chat_id = fail_chat_id
        self.sent: list[dict] = []
        self._seq = 500

    def is_configured(self) -> bool:
        return True

    def send_message(self, *, chat_id: str, text: str, reply_markup=None) -> dict:
        if self.fail_chat_id and str(chat_id) == str(self.fail_chat_id):
            return {"ok": False, "error_category": "telegram_http_403", "description": "Bot was blocked by user"}
        self._seq += 1
        self.sent.append({"chat_id": str(chat_id), "text": text, "message_id": self._seq})
        return {"ok": True, "result": {"message_id": self._seq}}


def test_multi_caregiver_telegram_linking_partial_failure_and_10min_scheduler():
    auth_rate_limiter.reset()
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)

    # 1. Register owner and 2 independent caregivers
    u_tok = client.post("/api/v1/auth/register", json={"email": "owner@navicane.test", "password": "Password123!", "role": "user", "full_name": "Owner"}).json()["token"]
    cg1_tok = client.post("/api/v1/auth/register", json={"email": "cg1@navicane.test", "password": "Password123!", "role": "caregiver", "full_name": "Parent"}).json()["token"]
    cg2_tok = client.post("/api/v1/auth/register", json={"email": "cg2@navicane.test", "password": "Password123!", "role": "caregiver", "full_name": "Friend"}).json()["token"]

    # 2. Invite & accept both caregivers
    inv1 = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {u_tok}"}, json={"caregiver_email": "cg1@navicane.test"}).json()["id"]
    inv2 = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {u_tok}"}, json={"caregiver_email": "cg2@navicane.test"}).json()["id"]
    assert client.post(f"/api/v1/caregivers/invitations/{inv1}/accept", headers={"Authorization": f"Bearer {cg1_tok}"}).status_code == 200
    assert client.post(f"/api/v1/caregivers/invitations/{inv2}/accept", headers={"Authorization": f"Bearer {cg2_tok}"}).status_code == 200

    cgs = client.get("/api/v1/caregivers", headers={"Authorization": f"Bearer {u_tok}"}).json()["caregivers"]
    assert len(cgs) == 2

    # 3. Independently link Telegram for both caregivers
    code1 = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u_tok}"}, json={"relationship_id": cgs[0]["link_id"]}).json()["linking_code"]
    code2 = client.post("/api/v1/telegram/link", headers={"Authorization": f"Bearer {u_tok}"}, json={"relationship_id": cgs[1]["link_id"]}).json()["linking_code"]

    bot = MultiCaregiverFakeBot(fail_chat_id="22202")
    with SessionLocal() as db:
        process_telegram_update(db, update={"update_id": 9001, "message": {"text": f"/start {code1}", "from": {"id": 11101, "username": "parent_tg"}, "chat": {"id": 11101}}}, bot_client=bot)
        process_telegram_update(db, update={"update_id": 9002, "message": {"text": f"/start {code2}", "from": {"id": 22202, "username": "friend_tg"}, "chat": {"id": 22202}}}, bot_client=bot)

    summary = client.get("/api/v1/dashboard/summary", headers={"Authorization": f"Bearer {u_tok}"}).json()
    assert summary["caregiver_count"] == 2
    assert summary["telegram_linked_count"] == 2

    # 4. Trigger SOS with initial GPS -> creates 2 deliveries; partial failure (11101 SENT, 22202 FAILED)
    sos = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {u_tok}"}, json={
        "trigger_source": "app",
        "idempotency_key": "multi-cg-sos-1",
        "location": {"latitude": 16.1691, "longitude": 74.8230, "accuracy_meters": 12, "source": "phone_gps"},
    }).json()["session"]
    sid = sos["id"]

    with SessionLocal() as db:
        results = dispatch_pending_deliveries_for_session(db, session_id=sid, bot_client=bot)
        assert len(results) == 2
        statuses = {d.status for d in results}
        assert statuses == {"SENT", "FAILED"}

    # 5. Simulate 10-minute progression + fresh location update
    client.post(f"/api/v1/sos/{sid}/locations", headers={"Authorization": f"Bearer {u_tok}"}, json={
        "latitude": 19.0760, "longitude": 72.8777, "accuracy_meters": 9, "source": "phone_gps",
    })
    future = datetime.now(timezone.utc) + timedelta(minutes=11)
    with SessionLocal() as db:
        claimed = claim_due_jobs(db, worker_id="test-worker", now=future)
        assert len(claimed) == 1
        res = process_claimed_job(db, job_id=claimed[0].id, worker_id="test-worker", now=future)
        assert res["processed"] is True
        assert res["deliveries_queued"] == 2

    # 6. Stop location sharing -> cancels pending job & preserves emergency_status
    stop = client.post(f"/api/v1/sos/{sid}/stop", headers={"Authorization": f"Bearer {u_tok}"}).json()
    assert stop["session"]["sharing_status"] == "STOPPED"
    assert stop["session"]["emergency_status"] == "ACTIVE"
    with SessionLocal() as db:
        pending_jobs = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == sid, ScheduledJobRecord.status == "PENDING").count()
        assert pending_jobs == 0

    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
