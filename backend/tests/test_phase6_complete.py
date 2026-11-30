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
from app.core.rate_limit import RedisBackedRateLimiter, auth_rate_limiter
from app.db.base import Base
from app.db.models import AuditEvent, NotificationDelivery, SOSSessionTransition, ScheduledJobRecord
from app.db.session import get_db
from app.jobs.scheduler import claim_due_jobs, process_claimed_job, recover_abandoned_jobs
from app.main import create_app


@pytest.fixture()
def phase6_env():
    auth_rate_limiter.reset()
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
    auth_rate_limiter.reset()
    Base.metadata.drop_all(bind=engine)


def test_alembic_upgrade_all_revisions(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "phase6_all.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("ALLOW_SQLITE_FOR_TESTS", "true")
    get_settings.cache_clear()
    try:
        cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
        command.upgrade(cfg, "head")
        assert db_file.exists()
    finally:
        get_settings.cache_clear()


def test_refresh_token_rotation_and_logout_revocation(phase6_env):
    client, _ = phase6_env
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "rt@navicane.test", "password": "Password123!", "role": "user"},
    )
    assert reg.status_code == 201
    assert "X-Request-ID" in reg.headers
    rt1 = reg.json()["refresh_token"]
    access1 = reg.json()["token"]
    assert rt1

    # Rotate refresh token
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert ref.status_code == 200
    rt2 = ref.json()["refresh_token"]
    assert rt2 != rt1

    # Replay of rotated refresh token rejected
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": rt1}).status_code == 401

    # Logout revokes rt2
    assert client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {access1}"}, json={"refresh_token": rt2}).status_code == 200
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": rt2}).status_code == 401


def test_durable_scheduler_recovery_backoff_and_stop_race(phase6_env):
    client, SessionLocal = phase6_env

    u_tok = client.post("/api/v1/auth/register", json={"email": "u@navicane.test", "password": "Password123!", "role": "user"}).json()["token"]
    cg_tok = client.post("/api/v1/auth/register", json={"email": "cg@navicane.test", "password": "Password123!", "role": "caregiver"}).json()["token"]
    out_tok = client.post("/api/v1/auth/register", json={"email": "out@navicane.test", "password": "Password123!", "role": "user"}).json()["token"]

    inv_id = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {u_tok}"}, json={"caregiver_email": "cg@navicane.test"}).json()["id"]
    client.post(f"/api/v1/caregivers/invitations/{inv_id}/accept", headers={"Authorization": f"Bearer {cg_tok}"})

    # Create SOS -> transition + initial PENDING delivery record + scheduled job
    sos = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {u_tok}"}, json={"idempotency_key": "sched-1"}).json()["session"]
    sid = sos["id"]

    # Deliveries endpoint authorization
    assert client.get(f"/api/v1/sos/{sid}/deliveries", headers={"Authorization": f"Bearer {out_tok}"}).status_code == 403
    deliveries = client.get(f"/api/v1/sos/{sid}/deliveries", headers={"Authorization": f"Bearer {cg_tok}"}).json()
    assert len(deliveries) == 1
    assert deliveries[0]["message_type"] == "SOS_INITIAL"
    assert deliveries[0]["status"] == "PENDING"

    with SessionLocal() as db:
        transitions = db.query(SOSSessionTransition).filter(SOSSessionTransition.session_id == sid).all()
        assert len(transitions) == 1

        # Move due time to past so worker can claim
        job = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == sid).first()
        due_time = datetime.now(timezone.utc) - timedelta(seconds=5)
        job.run_at = due_time
        db.commit()

        # Worker 1 claims; Worker 2 cannot duplicate-claim
        claimed1 = claim_due_jobs(db, worker_id="worker-1")
        assert len(claimed1) == 1
        claimed2 = claim_due_jobs(db, worker_id="worker-2")
        assert len(claimed2) == 0

        # Transient error triggers backoff -> PENDING; 3rd failure -> FAILED
        r1 = process_claimed_job(db, job_id=job.id, worker_id="worker-1", simulate_transient_error="network_timeout")
        assert r1["status"] == "PENDING"
        r2 = process_claimed_job(db, job_id=job.id, worker_id="worker-1", simulate_transient_error="network_timeout")
        assert r2["status"] == "PENDING"
        r3 = process_claimed_job(db, job_id=job.id, worker_id="worker-1", simulate_transient_error="network_timeout")
        assert r3["status"] == "FAILED"

        # Add a fresh due job and test successful processing + next 10-min schedule
        job_ok = ScheduledJobRecord(
            session_id=sid,
            job_type="LOCATION_UPDATE",
            idempotency_key=f"{sid}:manual-due",
            run_at=due_time,
            status="PENDING",
        )
        db.add(job_ok)
        db.commit()

        claimed_ok = claim_due_jobs(db, worker_id="worker-1")
        assert len(claimed_ok) == 1
        res_ok = process_claimed_job(db, job_id=job_ok.id, worker_id="worker-1")
        assert res_ok["processed"] is True
        assert res_ok["deliveries_queued"] == 1

        # Simulate expired lease recovery on worker restart
        next_job = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == sid, ScheduledJobRecord.status == "PENDING").first()
        next_job.status = "RUNNING"
        next_job.locked_by = "crashed-worker"
        next_job.locked_until = datetime.now(timezone.utc) - timedelta(seconds=10)
        db.commit()

        rec = recover_abandoned_jobs(db)
        assert rec["recovered"] == 1

        # STOP / UPDATE RACE TEST:
        # Worker claims the recovered job BEFORE caregiver calls /stop
        next_job.run_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
        race_claimed = claim_due_jobs(db, worker_id="worker-race")
        assert len(race_claimed) == 1
        race_job_id = race_claimed[0].id

    # Caregiver commits stop_location_sharing while worker holds claimed job
    stop_res = client.post(f"/api/v1/sos/{sid}/stop", headers={"Authorization": f"Bearer {cg_tok}"})
    assert stop_res.status_code == 200

    # Worker now executes the already-claimed job -> MUST abort and cancel, zero deliveries added
    with SessionLocal() as db:
        before_count = db.query(NotificationDelivery).filter(NotificationDelivery.session_id == sid).count()
        race_outcome = process_claimed_job(db, job_id=race_job_id, worker_id="worker-race")
        assert race_outcome["processed"] is False
        assert race_outcome["reason"] == "sharing_stopped"
        after_count = db.query(NotificationDelivery).filter(NotificationDelivery.session_id == sid).count()
        assert after_count == before_count
        assert db.query(AuditEvent).filter(AuditEvent.action == "JOB_CANCELLED_ON_STOP").first() is not None


def test_redis_unavailable_rate_limiter_fallback():
    rl = RedisBackedRateLimiter(redis_url="redis://127.0.0.1:63999/0", max_requests=2, window_seconds=60)
    assert rl.allow("k1") is True
    assert rl.allow("k1") is True
    assert rl.allow("k1") is False
