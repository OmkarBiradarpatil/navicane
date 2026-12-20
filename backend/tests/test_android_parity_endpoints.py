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
from app.db.session import get_db
from app.main import create_app


@pytest.fixture()
def client():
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
    test_client = TestClient(app)
    yield test_client
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_alembic_0005_migration(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "alembic_0005.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file}")
    get_settings.cache_clear()
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_file}")
    command.upgrade(cfg, "head")
    assert db_file.exists()


def test_device_provision_restore_and_revoke(client: TestClient):
    res = client.post(
        "/api/v1/auth/device-provision",
        json={
            "device_identifier": "android-test-001",
            "label": "Pixel Test Cane",
            "full_name": "Asha Kumar",
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["token"]
    assert data["refresh_token"]
    assert data["device_secret"]
    assert data["device"]["device_identifier"] == "android-test-001"
    assert data["device"]["pairing_status"] == "paired"
    assert data["user"]["full_name"] == "Asha Kumar"
    secret = data["device_secret"]
    device_id = data["device"]["id"]
    token = data["token"]

    # Re-provision without secret or wrong secret must fail with 403
    no_secret = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-test-001"},
    )
    assert no_secret.status_code == 403

    bad_secret = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-test-001", "device_secret": "wrong-secret-value-123456"},
    )
    assert bad_secret.status_code == 403

    # Re-provision with valid secret restores session
    restored = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-test-001", "device_secret": secret},
    )
    assert restored.status_code == 201
    assert restored.json()["device_secret"] is None
    assert restored.json()["user"]["id"] == data["user"]["id"]

    # Revoke device
    rev = client.post(
        f"/api/v1/devices/{device_id}/revoke",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert rev.status_code == 200
    assert rev.json()["pairing_status"] == "revoked"

    # Re-provision after revoke must be blocked
    after_revoke = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-test-001", "device_secret": secret},
    )
    assert after_revoke.status_code == 403


def test_emergency_profile_crud_validation_and_sos_authz(client: TestClient):
    # Provision user
    prov = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-profile-001", "full_name": "Rohan Sharma"},
    )
    assert prov.status_code == 201
    token = prov.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Initially 404
    missing = client.get("/api/v1/profile/emergency", headers=headers)
    assert missing.status_code == 404

    # Invalid phone / blood group rejected
    bad = client.put(
        "/api/v1/profile/emergency",
        headers=headers,
        json={
            "full_name": "Rohan Sharma",
            "blood_group": "XYZ",
            "primary_contact_name": "Meera Sharma",
            "primary_contact_phone": "123",
        },
    )
    assert bad.status_code == 422

    # Valid save
    saved = client.put(
        "/api/v1/profile/emergency",
        headers=headers,
        json={
            "full_name": "Rohan Sharma",
            "blood_group": "O+",
            "primary_contact_name": "Meera Sharma",
            "primary_contact_phone": "+91 98765 43210",
            "secondary_contact_name": "Vikram Sharma",
            "secondary_contact_phone": "+91 98765 00000",
            "medical_notes": "Penicillin allergy",
            "caregiver_notes": "Prefers Kannada voice",
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["blood_group"] == "O+"
    assert saved.json()["primary_contact_phone"] == "+91 98765 43210"

    # Fetch persisted
    fetched = client.get("/api/v1/profile/emergency", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["medical_notes"] == "Penicillin allergy"

    # Create SOS session and check owner + unauthorized access to SOS emergency profile
    sos_res = client.post(
        "/api/v1/sos",
        headers=headers,
        json={"trigger_source": "android_app"},
    )
    assert sos_res.status_code == 201
    session_id = sos_res.json()["session"]["id"]

    owner_view = client.get(f"/api/v1/sos/{session_id}/emergency-profile", headers=headers)
    assert owner_view.status_code == 200
    assert owner_view.json()["full_name"] == "Rohan Sharma"

    # Another unrelated user must get 403
    other = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-other-999"},
    )
    other_token = other.json()["token"]
    denied = client.get(
        f"/api/v1/sos/{session_id}/emergency-profile",
        headers={"Authorization": f"Bearer {other_token}"},
    )
    assert denied.status_code == 403


def test_logout_revokes_refresh_token(client: TestClient):
    provisioned = client.post(
        "/api/v1/auth/device-provision",
        json={"device_identifier": "android-logout-001"},
    )
    assert provisioned.status_code == 201
    data = provisioned.json()

    logout = client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {data['token']}"},
        json={"refresh_token": data["refresh_token"]},
    )
    assert logout.status_code == 200

    refresh = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": data["refresh_token"]},
    )
    assert refresh.status_code == 401


def test_cors_preflight_allows_emergency_profile_put(client: TestClient):
    response = client.options(
        "/api/v1/profile/emergency",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert "PUT" in response.headers.get("access-control-allow-methods", "")
