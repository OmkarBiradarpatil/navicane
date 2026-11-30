from datetime import datetime, timedelta, timezone
import time
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.core.rate_limit import auth_rate_limiter
from app.core.security import create_access_token
from app.db.base import Base
from app.db.models import AuditEvent, CaregiverRelationship, User
from app.db.session import get_db
from app.main import create_app


@pytest.fixture()
def phase62_env():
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


def test_db_connectivity_and_transaction_rollback(phase62_env):
    _, SessionLocal = phase62_env
    with SessionLocal() as db:
        assert db.execute(text("SELECT 1")).scalar() == 1
        u = User(email="rollback@navicane.test", password_hash="x:y", role="user")
        db.add(u)
        db.flush()
        db.rollback()
        assert db.query(User).filter(User.email == "rollback@navicane.test").first() is None


def test_registration_password_hashing_duplicate_and_token_validation(phase62_env):
    client, SessionLocal = phase62_env

    res = client.post(
        "/api/v1/auth/register",
        json={"email": "Asha@Navicane.Test", "password": "StrongPassword123!", "role": "user", "full_name": "Asha"},
    )
    assert res.status_code == 201
    body = res.json()
    assert body["user"]["email"] == "asha@navicane.test"
    assert "password_hash" not in body["user"]
    assert body["user"]["account_status"] == "active"

    # Duplicate email rejected
    dup = client.post(
        "/api/v1/auth/register",
        json={"email": "asha@navicane.test", "password": "StrongPassword123!", "role": "user"},
    )
    assert dup.status_code == 409

    # Stored password is salted scrypt hash, not plaintext
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "asha@navicane.test").first()
        assert u is not None
        assert u.password_hash != "StrongPassword123!"
        assert ":" in u.password_hash

    # Invalid & expired tokens rejected
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer invalid.token"}).status_code == 401

    settings = get_settings()
    expired_token = create_access_token(
        subject="00000000-0000-0000-0000-000000000000",
        email="asha@navicane.test",
        role="user",
        secret_key=settings.auth_secret_key,
        expires_minutes=-5,
    )
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {expired_token}"}).status_code == 401

    # Failed login records AUTH_LOGIN_FAILED without leaking password
    bad_login = client.post("/api/v1/auth/login", json={"email": "asha@navicane.test", "password": "WrongPassword!"})
    assert bad_login.status_code == 401
    with SessionLocal() as db:
        evt = db.query(AuditEvent).filter(AuditEvent.action == "AUTH_LOGIN_FAILED").first()
        assert evt is not None
        assert "WrongPassword!" not in evt.metadata_json

    # Suspended account rejected
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == "asha@navicane.test").first()
        u.account_status = "suspended"
        db.commit()
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {body['token']}"}).status_code == 403
    assert client.post("/api/v1/auth/login", json={"email": "asha@navicane.test", "password": "StrongPassword123!"}).status_code == 403


def test_device_ownership_caregiver_acceptance_and_revocation_idor(phase62_env):
    client, SessionLocal = phase62_env

    u_token = client.post(
        "/api/v1/auth/register",
        json={"email": "owner@navicane.test", "password": "Password123!", "role": "user"},
    ).json()["token"]
    cg_token = client.post(
        "/api/v1/auth/register",
        json={"email": "cg@navicane.test", "password": "Password123!", "role": "caregiver"},
    ).json()["token"]
    other_token = client.post(
        "/api/v1/auth/register",
        json={"email": "other@navicane.test", "password": "Password123!", "role": "user"},
    ).json()["token"]

    # Device ownership & cross-user IDOR
    dev = client.post(
        "/api/v1/devices/pair",
        headers={"Authorization": f"Bearer {u_token}"},
        json={"device_identifier": "dev-ref-01", "label": "Cane"},
    ).json()
    assert client.get(f"/api/v1/devices/{dev['id']}", headers={"Authorization": f"Bearer {u_token}"}).status_code == 200
    assert client.get(f"/api/v1/devices/{dev['id']}", headers={"Authorization": f"Bearer {other_token}"}).status_code == 403

    # Create SOS session for authorization checks
    sos = client.post(
        "/api/v1/sos",
        headers={"Authorization": f"Bearer {u_token}"},
        json={"device_id": dev["id"], "idempotency_key": "phase62-sos-1"},
    ).json()["session"]

    # Caregiver invited -> NO access before acceptance
    inv = client.post(
        "/api/v1/caregivers/invitations",
        headers={"Authorization": f"Bearer {u_token}"},
        json={"caregiver_email": "cg@navicane.test"},
    ).json()
    assert client.get(f"/api/v1/sos/{sos['id']}", headers={"Authorization": f"Bearer {cg_token}"}).status_code == 403

    # Caregiver accepts -> access granted & lifecycle timestamps set
    assert client.post(f"/api/v1/caregivers/invitations/{inv['id']}/accept", headers={"Authorization": f"Bearer {cg_token}"}).status_code == 200
    assert client.get(f"/api/v1/sos/{sos['id']}", headers={"Authorization": f"Bearer {cg_token}"}).status_code == 200

    cgs = client.get("/api/v1/caregivers", headers={"Authorization": f"Bearer {u_token}"}).json()["caregivers"]
    assert len(cgs) == 1
    rel_id = cgs[0]["link_id"]

    with SessionLocal() as db:
        rel = db.get(CaregiverRelationship, rel_id)
        assert rel.invited_at is not None
        assert rel.accepted_at is not None
        assert rel.revoked_at is None

    # Unrelated user cannot revoke
    assert client.post(f"/api/v1/caregivers/{rel_id}/revoke", headers={"Authorization": f"Bearer {other_token}"}).status_code == 403

    # Owner revokes caregiver -> caregiver loses access immediately
    rev = client.post(f"/api/v1/caregivers/{rel_id}/revoke", headers={"Authorization": f"Bearer {u_token}"})
    assert rev.status_code == 200
    assert rev.json()["status"] == "revoked"
    assert client.get(f"/api/v1/sos/{sos['id']}", headers={"Authorization": f"Bearer {cg_token}"}).status_code == 403

    with SessionLocal() as db:
        rel = db.get(CaregiverRelationship, rel_id)
        assert rel.revoked_at is not None
        assert db.query(AuditEvent).filter(AuditEvent.action == "CAREGIVER_REVOKED").first() is not None
        assert db.query(AuditEvent).filter(AuditEvent.action == "AUTHZ_DENIED").first() is not None


def test_auth_rate_limiting(phase62_env):
    client, _ = phase62_env
    auth_rate_limiter.reset()
    for _ in range(30):
        r = client.post("/api/v1/auth/login", json={"email": "nobody@navicane.test", "password": "wrong"})
        assert r.status_code == 401
    blocked = client.post("/api/v1/auth/login", json={"email": "nobody@navicane.test", "password": "wrong"})
    assert blocked.status_code == 429
