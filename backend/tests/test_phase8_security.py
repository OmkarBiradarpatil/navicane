from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.cleanup import cleanup_expired_location_records, cleanup_expired_telegram_tokens
from app.core.config import get_settings
from app.core.rate_limit import auth_rate_limiter
from app.core.security import create_access_token
from app.db.base import Base
from app.db.models import Device, LocationRecord, RefreshToken, SOSSession, TelegramLinkToken, User
from app.db.session import get_db
from app.main import create_app
from app.telegram.handlers import process_telegram_update


@pytest.fixture()
def phase8_env(monkeypatch):
    auth_rate_limiter.reset()
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "test-phase8-secret-xyz-token")
    monkeypatch.setenv("TELEGRAM_BOT_USERNAME", "navicane_p8_bot")
    get_settings.cache_clear()

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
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
    with TestClient(app) as client:
        yield client, TestingSessionLocal
    app.dependency_overrides.clear()
    auth_rate_limiter.reset()
    get_settings.cache_clear()
    Base.metadata.drop_all(bind=engine)


def test_idor_and_cross_user_authorization(phase8_env):
    """
    IDOR & Ownership Invariants:
    - User A pairs a device; User B cannot read it (403).
    - User A creates SOS; User B cannot read session, submit location, stop sharing,
      or read location/delivery records (403).
    - An accepted caregiver CAN read SOS, but after revocation loses access immediately (403).
    """
    client, SessionLocal = phase8_env

    # 1. Register User A, User B, and Caregiver
    res_a = client.post("/api/v1/auth/register", json={
        "email": "user_a@test.local", "password": "UserPass123!", "role": "user", "full_name": "Alice"
    })
    assert res_a.status_code == 201
    tok_a = res_a.json()["token"]

    res_b = client.post("/api/v1/auth/register", json={
        "email": "user_b@test.local", "password": "UserPass123!", "role": "user", "full_name": "Bob"
    })
    assert res_b.status_code == 201
    tok_b = res_b.json()["token"]

    res_cg = client.post("/api/v1/auth/register", json={
        "email": "cg_p8@test.local", "password": "CgPass1234!", "role": "caregiver", "full_name": "Caregiver Charlie"
    })
    assert res_cg.status_code == 201
    tok_cg = res_cg.json()["token"]

    # 2. User A pairs device
    dev_res = client.post("/api/v1/devices/pair", headers={"Authorization": f"Bearer {tok_a}"}, json={
        "device_identifier": "stick-alice-01", "label": "Alice Stick"
    })
    assert dev_res.status_code == 201
    dev_id = dev_res.json()["id"]

    # User B attempts to read Alice's device -> 403
    idor_dev = client.get(f"/api/v1/devices/{dev_id}", headers={"Authorization": f"Bearer {tok_b}"})
    assert idor_dev.status_code == 403

    # 3. User A creates SOS session
    sos_res = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok_a}"}, json={
        "trigger_source": "app",
        "location": {"latitude": 18.5204, "longitude": 73.8567, "accuracy_meters": 10.0}
    })
    assert sos_res.status_code == 201
    session_id = sos_res.json()["session"]["id"]

    # User B attempts to access Alice's SOS -> 403 on all endpoints
    assert client.get(f"/api/v1/sos/{session_id}", headers={"Authorization": f"Bearer {tok_b}"}).status_code == 403
    assert client.post(f"/api/v1/sos/{session_id}/locations", headers={"Authorization": f"Bearer {tok_b}"}, json={
        "latitude": 18.5300, "longitude": 73.8600
    }).status_code == 403
    assert client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {tok_b}"}).status_code == 403
    assert client.get(f"/api/v1/sos/{session_id}/locations", headers={"Authorization": f"Bearer {tok_b}"}).status_code == 403
    assert client.get(f"/api/v1/sos/{session_id}/deliveries", headers={"Authorization": f"Bearer {tok_b}"}).status_code == 403

    # 4. User A invites Charlie, Charlie accepts
    inv_res = client.post("/api/v1/caregivers/invitations", headers={"Authorization": f"Bearer {tok_a}"}, json={
        "caregiver_email": "cg_p8@test.local"
    })
    assert inv_res.status_code == 201
    inv_id = inv_res.json()["id"]

    accept_res = client.post(f"/api/v1/caregivers/invitations/{inv_id}/accept", headers={"Authorization": f"Bearer {tok_cg}"})
    assert accept_res.status_code == 200

    # Charlie (active caregiver) CAN view Alice's SOS
    cg_sos = client.get(f"/api/v1/sos/{session_id}", headers={"Authorization": f"Bearer {tok_cg}"})
    assert cg_sos.status_code == 200
    assert cg_sos.json()["id"] == session_id

    # 5. User A revokes Charlie
    cg_list = client.get("/api/v1/caregivers", headers={"Authorization": f"Bearer {tok_a}"}).json()["caregivers"]
    rel_id = cg_list[0]["link_id"]
    revoke_res = client.post(f"/api/v1/caregivers/{rel_id}/revoke", headers={"Authorization": f"Bearer {tok_a}"})
    assert revoke_res.status_code == 200

    # Charlie IMMEDIATELY loses access -> 403
    revoked_sos = client.get(f"/api/v1/sos/{session_id}", headers={"Authorization": f"Bearer {tok_cg}"})
    assert revoked_sos.status_code == 403


def test_refresh_token_lifecycle_and_rotation(phase8_env):
    """
    Refresh Token Security:
    - Atomic rotation: old token is invalidated upon refresh.
    - Replay attempt with old token fails (401).
    - Expired refresh token fails (401).
    - Logout revokes refresh token; subsequent refresh fails (401).
    - Suspended user account cannot refresh tokens (403).
    """
    client, SessionLocal = phase8_env

    reg_res = client.post("/api/v1/auth/register", json={
        "email": "rot_user@test.local", "password": "SecurePassword1!", "role": "user"
    })
    assert reg_res.status_code == 201
    data = reg_res.json()
    ref_1 = data["refresh_token"]
    user_id = data["user"]["id"]

    # 1. First refresh -> succeeds and returns ref_2
    ref_res1 = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_1})
    assert ref_res1.status_code == 200
    ref_2 = ref_res1.json()["refresh_token"]
    assert ref_2 != ref_1

    # 2. Replay of ref_1 -> fails (401)
    replay_res = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_1})
    assert replay_res.status_code == 401

    # 3. Simulate expired token
    with SessionLocal() as db:
        rt_row = db.query(RefreshToken).filter(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)).first()
        rt_row.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.commit()

    expired_res = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_2})
    assert expired_res.status_code == 401

    # 4. Issue fresh token, then logout -> refresh fails
    login_res = client.post("/api/v1/auth/login", json={"email": "rot_user@test.local", "password": "SecurePassword1!"})
    assert login_res.status_code == 200
    acc_tok = login_res.json()["token"]
    ref_3 = login_res.json()["refresh_token"]

    logout_res = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {acc_tok}"}, json={"refresh_token": ref_3})
    assert logout_res.status_code == 200

    post_logout_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_3})
    assert post_logout_ref.status_code == 401

    # 5. Suspended account cannot refresh
    login_res2 = client.post("/api/v1/auth/login", json={"email": "rot_user@test.local", "password": "SecurePassword1!"})
    ref_4 = login_res2.json()["refresh_token"]

    with SessionLocal() as db:
        user = db.get(User, user_id)
        user.account_status = "suspended"
        db.commit()

    suspended_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": ref_4})
    assert suspended_ref.status_code == 403


def test_authentication_edge_cases_and_token_tampering(phase8_env):
    """
    Access Token Security:
    - Missing Authorization header -> 401
    - Malformed Bearer header -> 401
    - Tampered signature -> 401
    - Expired access token -> 401
    - Suspended account on protected route -> 403
    """
    client, SessionLocal = phase8_env
    settings = get_settings()

    reg_res = client.post("/api/v1/auth/register", json={
        "email": "token_test@test.local", "password": "Password123!", "role": "user"
    })
    assert reg_res.status_code == 201
    user_id = reg_res.json()["user"]["id"]

    # Missing header
    assert client.get("/api/v1/me").status_code == 401

    # Malformed header
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer not-a-valid-jwt"}).status_code == 401
    assert client.get("/api/v1/me", headers={"Authorization": "Basic 12345"}).status_code == 401

    # Token signed with wrong secret key
    forged_token = create_access_token(
        subject=user_id,
        email="token_test@test.local",
        role="user",
        secret_key="attacker-secret-key-that-does-not-match",
    )
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {forged_token}"}).status_code == 401

    # Expired token
    expired_token = create_access_token(
        subject=user_id,
        email="token_test@test.local",
        role="user",
        secret_key=settings.auth_secret_key,
        expires_minutes=-5,  # 5 minutes in past
    )
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {expired_token}"}).status_code == 401

    # Valid token but account is suspended
    valid_token = create_access_token(
        subject=user_id,
        email="token_test@test.local",
        role="user",
        secret_key=settings.auth_secret_key,
    )
    with SessionLocal() as db:
        u = db.get(User, user_id)
        u.account_status = "suspended"
        db.commit()

    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {valid_token}"}).status_code == 403


def test_input_validation_and_payload_limits(phase8_env):
    """
    Input Validation & API Hardening:
    - Password complexity: requires at least 2 character classes -> 422
    - Invalid email format -> 400
    - Duplicate registration -> 409
    - Coordinate validation: out of range -> 400
    - Payload size limit: payload > 1MB returns 413
    """
    client, _ = phase8_env

    # 1. Password complexity checks
    # All lowercase -> 422
    res_low = client.post("/api/v1/auth/register", json={"email": "val1@test.local", "password": "passwordonly", "role": "user"})
    assert res_low.status_code == 422

    # All digits -> 422
    res_dig = client.post("/api/v1/auth/register", json={"email": "val2@test.local", "password": "1234567890", "role": "user"})
    assert res_dig.status_code == 422

    # Compliant password (mix of upper/lower/digits) -> 201
    res_ok = client.post("/api/v1/auth/register", json={"email": "val_ok@test.local", "password": "Pass1234!", "role": "user"})
    assert res_ok.status_code == 201
    tok = res_ok.json()["token"]

    # 2. Invalid email format
    assert client.post("/api/v1/auth/register", json={"email": "no-at-sign", "password": "ValidPass123!", "role": "user"}).status_code == 400
    assert client.post("/api/v1/auth/register", json={"email": "no-dot@domain", "password": "ValidPass123!", "role": "user"}).status_code == 400

    # 3. Duplicate email
    assert client.post("/api/v1/auth/register", json={"email": "val_ok@test.local", "password": "ValidPass123!", "role": "user"}).status_code == 409

    # 4. Out-of-range coordinates on SOS
    res_bad_coords = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok}"}, json={
        "trigger_source": "app",
        "location": {"latitude": 95.0, "longitude": 73.0}  # lat > 90
    })
    assert res_bad_coords.status_code == 400

    res_bad_coords2 = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok}"}, json={
        "trigger_source": "app",
        "location": {"latitude": 18.0, "longitude": 200.0}  # lon > 180
    })
    assert res_bad_coords2.status_code == 400

    # 5. Payload size limit (> 1MB)
    large_payload = "A" * (1024 * 1024 + 100)
    res_large = client.post(
        "/api/v1/auth/login",
        headers={"Content-Length": str(len(large_payload))},
        content=large_payload,
    )
    assert res_large.status_code == 413


def test_location_privacy_and_data_retention_cleanup(phase8_env):
    """
    Privacy and Data Retention:
    - Location records are private to owner and authorized caregivers only.
    - Data cleanup removes stopped session locations older than retention cutoff (90 days).
    - Active SOS session locations are NEVER deleted by retention cleanup.
    - Consumed/revoked Telegram tokens older than cutoff are cleaned up; active tokens remain.
    """
    client, SessionLocal = phase8_env

    reg_res = client.post("/api/v1/auth/register", json={
        "email": "privacy_user@test.local", "password": "PrivacyPass123!", "role": "user"
    })
    tok = reg_res.json()["token"]
    user_id = reg_res.json()["user"]["id"]

    # Create SOS with initial location
    sos_res = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok}"}, json={
        "trigger_source": "app",
        "location": {"latitude": 12.9716, "longitude": 77.5946, "accuracy_meters": 5.0}
    })
    session_id = sos_res.json()["session"]["id"]

    with SessionLocal() as db:
        # Age the location record by 100 days
        loc = db.query(LocationRecord).filter(LocationRecord.session_id == session_id).first()
        assert loc is not None
        loc.received_at = datetime.now(timezone.utc) - timedelta(days=100)
        db.commit()

        # Run retention cleanup while session is ACTIVE -> location must NOT be deleted
        deleted_active = cleanup_expired_location_records(db)
        assert deleted_active == 0
        assert db.get(LocationRecord, loc.id) is not None

    # Stop location sharing
    stop_res = client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {tok}"})
    assert stop_res.status_code == 200

    with SessionLocal() as db:
        # Now session is STOPPED and location is > 90 days old -> should be cleaned up
        deleted_stopped = cleanup_expired_location_records(db)
        assert deleted_stopped == 1
        assert db.get(LocationRecord, loc.id) is None

    # Test Telegram token cleanup
    with SessionLocal() as db:
        # Create an old REVOKED token and a fresh LINK_PENDING token
        old_revoked = TelegramLinkToken(
            relationship_id="rel-1",
            user_id=user_id,
            caregiver_user_id=user_id,
            token_hash="hash_old_revoked",
            status="REVOKED",
            expires_at=datetime.now(timezone.utc) - timedelta(days=5),
            created_at=datetime.now(timezone.utc) - timedelta(days=2),
        )
        fresh_pending = TelegramLinkToken(
            relationship_id="rel-2",
            user_id=user_id,
            caregiver_user_id=user_id,
            token_hash="hash_fresh_pending",
            status="LINK_PENDING",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
            created_at=datetime.now(timezone.utc),
        )
        db.add_all([old_revoked, fresh_pending])
        db.commit()
        token_id = str(old_revoked.id)
        fresh_id = str(fresh_pending.id)

        deleted_toks = cleanup_expired_telegram_tokens(db)
        assert deleted_toks == 1
        assert db.get(TelegramLinkToken, token_id) is None
        assert db.get(TelegramLinkToken, fresh_id) is not None


def test_telegram_security_and_callback_authorization(phase8_env):
    """
    Telegram Security:
    - Webhook rejects requests missing or carrying invalid secret token (401).
    - Callback queries from unlinked or unauthorized Telegram accounts are denied.
    """
    client, SessionLocal = phase8_env

    # 1. Missing secret token -> 401
    res_no_sec = client.post("/api/v1/telegram/webhook", json={"update_id": 9999})
    assert res_no_sec.status_code == 401

    # 2. Invalid secret token -> 401
    res_bad_sec = client.post(
        "/api/v1/telegram/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": "completely-wrong-secret"},
        json={"update_id": 9999},
    )
    assert res_bad_sec.status_code == 401

    # 3. Valid secret token with forged callback -> unauthorized
    with SessionLocal() as db:
        res = process_telegram_update(
            db,
            update={
                "update_id": 8888,
                "callback_query": {
                    "id": "cq-attacker",
                    "from": {"id": 999999, "username": "attacker"},
                    "message": {"chat": {"id": 999999}},
                    "data": "stop:some-session-id",
                },
            },
        )
        assert res["ok"] is False
        assert res["reason"] == "unauthorized"


def test_sos_invariants_and_durability(phase8_env):
    """
    SOS State Invariants:
    - Stop sharing is idempotent: repeated stop returns already_stopped=True.
    - Subsequent location submission after stop returns 409.
    - Stopping location sharing does NOT falsely resolve emergency_status.
    - SOS session survives across independent database sessions.
    """
    client, SessionLocal = phase8_env

    reg_res = client.post("/api/v1/auth/register", json={
        "email": "sos_inv@test.local", "password": "Password123!", "role": "user"
    })
    tok = reg_res.json()["token"]

    # Create SOS
    sos_res = client.post("/api/v1/sos", headers={"Authorization": f"Bearer {tok}"}, json={
        "trigger_source": "hardware_button"
    })
    assert sos_res.status_code == 201
    session_id = sos_res.json()["session"]["id"]
    initial_emergency_status = sos_res.json()["session"]["emergency_status"]
    assert "ACTIVE" in initial_emergency_status

    # 1. First stop request
    stop1 = client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {tok}"})
    assert stop1.status_code == 200
    assert stop1.json()["already_stopped"] is False
    assert stop1.json()["session"]["sharing_status"] == "STOPPED"
    # Invariant: emergency_status is NOT marked RESOLVED or CANCELLED
    assert stop1.json()["session"]["emergency_status"] == initial_emergency_status

    # 2. Second stop request (idempotent)
    stop2 = client.post(f"/api/v1/sos/{session_id}/stop", headers={"Authorization": f"Bearer {tok}"})
    assert stop2.status_code == 200
    assert stop2.json()["already_stopped"] is True

    # 3. Late location submission rejected with 409
    late_loc = client.post(f"/api/v1/sos/{session_id}/locations", headers={"Authorization": f"Bearer {tok}"}, json={
        "latitude": 18.5204, "longitude": 73.8567
    })
    assert late_loc.status_code == 409

    # 4. Verify persistence in clean database session
    with SessionLocal() as db:
        persisted = db.get(SOSSession, session_id)
        assert persisted is not None
        assert persisted.sharing_status == "STOPPED"
        assert persisted.stopped_at is not None
