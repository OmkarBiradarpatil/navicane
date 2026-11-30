"""
Real PostgreSQL & Redis Integration Test Suite.

Requires live PostgreSQL (and optional Redis) via environment variables:
  POSTGRES_TEST_URL=postgresql+psycopg://navicane:navicane@127.0.0.1:5432/navicane_test
  REDIS_TEST_URL=redis://127.0.0.1:6379/0
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db.models import ScheduledJobRecord
from app.db.session import get_db
from app.jobs.scheduler import claim_due_jobs, process_claimed_job
from app.main import create_app

POSTGRES_TEST_URL = os.getenv("POSTGRES_TEST_URL", "")

pytestmark = pytest.mark.skipif(
    not POSTGRES_TEST_URL,
    reason="POSTGRES_TEST_URL not set; live PostgreSQL unavailable on host",
)


@pytest.fixture()
def pg_env(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", POSTGRES_TEST_URL)
    get_settings.cache_clear()
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(cfg, "head")

    engine = create_engine(POSTGRES_TEST_URL, pool_pre_ping=True)
    PgSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    app = create_app()

    def override_get_db():
        db = PgSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, PgSession
    app.dependency_overrides.clear()
    get_settings.cache_clear()


def test_postgres_concurrent_job_claiming_skip_locked(pg_env):
    client, PgSession = pg_env
    tok = client.post(
        "/api/v1/auth/register",
        json={"email": f"pg_{datetime.now().timestamp()}@navicane.test", "password": "Password123!", "role": "user"},
    ).json()["token"]
    sos = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok}"}, json={"idempotency_key": f"pg-{datetime.now().timestamp()}"}).json()["session"]

    with PgSession() as db:
        job = db.query(ScheduledJobRecord).filter(ScheduledJobRecord.session_id == sos["id"]).first()
        job.run_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()

    def claim_worker(wid: str):
        with PgSession() as db:
            return [j.id for j in claim_due_jobs(db, worker_id=wid)]

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(claim_worker, "pg-w1")
        f2 = pool.submit(claim_worker, "pg-w2")
        r1, r2 = f1.result(), f2.result()

    assert len(r1) + len(r2) == 1
