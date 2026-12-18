import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.auth.deps import get_current_user, is_authorized_for_user
from app.core.config import get_settings
from app.core.rate_limit import auth_rate_limiter
from app.core.security import create_access_token, hash_password, verify_password
from app.db.models import (
    AuditEvent,
    CaregiverInvitation,
    CaregiverRelationship,
    Device,
    EmergencyProfile,
    LocationRecord,
    NotificationDelivery,
    RefreshToken,
    SOSSession,
    TelegramLink,
    TelegramLinkToken,
    User,
)
from app.db.session import check_db_health, get_db
from app.events.adapter import DeviceEventAdapter, EventValidationError, SosRoutingError
from app.sos.state_machine import create_sos_session, record_sos_location, stop_location_sharing
from app.telegram.dispatcher import dispatch_pending_deliveries_for_session, get_bot_client
from app.telegram.handlers import process_telegram_update
from app.telegram.linking import create_linking_token, revoke_telegram_for_relationship, unlink_telegram
from app.api.v1.schemas import (
    AuthOut,
    CaregiverInviteIn,
    CaregiverInviteOut,
    DeliveryOut,
    DemoLoginIn,
    DeviceEventIn,
    DeviceEventOut,
    DeviceOut,
    DevicePairIn,
    DeviceProvisionIn,
    DeviceProvisionOut,
    EmergencyProfileIn,
    EmergencyProfileOut,
    LocationIn,
    LocationOut,
    LoginIn,
    RefreshIn,
    RegisterIn,
    SOSCreateIn,
    SOSCreateOut,
    SOSSessionOut,
    SOSStopOut,
    TelegramLinkIn,
    TelegramLinkOut,
    TelegramTestAlertIn,
    TelegramTestAlertOut,
    UserOut,
)

router = APIRouter()
device_event_adapter = DeviceEventAdapter()


def _issue_refresh_token(db: Session, user_id: str) -> str:
    raw = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    db.add(
        RefreshToken(
            user_id=user_id,
            token_hash=token_hash,
            expires_at=datetime.now(timezone.utc) + timedelta(days=30),
        )
    )
    return raw


@router.get("/health", tags=["health"])
def health_check(db: Session = Depends(get_db)):
    check_db_health(db)
    settings = get_settings()
    return {
        "ok": True,
        "api_version": "v1",
        "database": "ok",
        "rate_limiter": auth_rate_limiter.status(),
        "telegram_configured": bool(settings.telegram_enabled and settings.telegram_bot_token),
        "worker_configured": bool(settings.redis_url and settings.redis_url.strip()),
    }


@router.post("/auth/register", response_model=AuthOut, status_code=status.HTTP_201_CREATED, tags=["auth"])
def register(payload: RegisterIn, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    if not auth_rate_limiter.allow(f"register:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many registration attempts.")
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid email is required.")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Account already exists.")

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        full_name=payload.full_name.strip(),
    )
    db.add(user)
    db.flush()
    record_audit_event(
        db,
        actor_user_id=user.id,
        entity_type="user",
        entity_id=user.id,
        action="USER_REGISTERED",
        metadata={"role": user.role},
    )
    refresh_raw = _issue_refresh_token(db, user.id)
    db.commit()
    db.refresh(user)

    settings = get_settings()
    token = create_access_token(
        subject=user.id,
        email=user.email,
        role=user.role,
        secret_key=settings.auth_secret_key,
        expires_minutes=settings.access_token_expire_minutes,
    )
    return AuthOut(token=token, refresh_token=refresh_raw, user=UserOut.model_validate(user))


@router.post("/auth/login", response_model=AuthOut, tags=["auth"])
def login(payload: LoginIn, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    if not auth_rate_limiter.allow(f"login:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts.")
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit_event(
            db,
            actor_user_id=user.id if user else None,
            entity_type="auth",
            entity_id=email or "unknown",
            action="AUTH_LOGIN_FAILED",
            metadata={"reason": "invalid_credentials"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if user.account_status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active.")

    record_audit_event(db, actor_user_id=user.id, entity_type="user", entity_id=user.id, action="USER_LOGGED_IN")
    refresh_raw = _issue_refresh_token(db, user.id)
    db.commit()

    settings = get_settings()
    token = create_access_token(
        subject=user.id,
        email=user.email,
        role=user.role,
        secret_key=settings.auth_secret_key,
        expires_minutes=settings.access_token_expire_minutes,
    )
    return AuthOut(token=token, refresh_token=refresh_raw, user=UserOut.model_validate(user))


@router.post("/auth/demo-login", response_model=AuthOut, tags=["auth"])
def demo_login(payload: DemoLoginIn, db: Session = Depends(get_db)):
    settings = get_settings()
    if settings.app_env == "production":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo login is disabled in production environments.",
        )

    # 1. Idempotently get or create Demo Cane User
    demo_user_email = "demo.user@navicane.test"
    demo_user = db.query(User).filter(User.email == demo_user_email).first()
    if not demo_user:
        demo_user = User(
            email=demo_user_email,
            password_hash=hash_password("NavicaneDemo2026!"),
            role="user",
            full_name="Demo Cane User",
            account_status="active",
        )
        db.add(demo_user)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=demo_user.id,
            entity_type="user",
            entity_id=demo_user.id,
            action="USER_REGISTERED",
            metadata={"role": "user", "demo": True},
        )

    # 2. Idempotently get or create Demo Caregiver
    demo_cg_email = "demo.caregiver@navicane.test"
    demo_cg = db.query(User).filter(User.email == demo_cg_email).first()
    if not demo_cg:
        demo_cg = User(
            email=demo_cg_email,
            password_hash=hash_password("NavicaneDemo2026!"),
            role="caregiver",
            full_name="Demo Caregiver",
            account_status="active",
        )
        db.add(demo_cg)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=demo_cg.id,
            entity_type="user",
            entity_id=demo_cg.id,
            action="USER_REGISTERED",
            metadata={"role": "caregiver", "demo": True},
        )

    # 3. Idempotently get or create Demo Device
    demo_device_ident = "NAV-DEMO-001"
    demo_device = db.query(Device).filter(Device.device_identifier == demo_device_ident).first()
    if not demo_device:
        demo_device = Device(
            owner_user_id=demo_user.id,
            device_identifier=demo_device_ident,
            label="Navicane Smart Cane (Demo)",
            pairing_status="paired",
            last_seen_at=datetime.now(timezone.utc),
        )
        db.add(demo_device)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=demo_user.id,
            entity_type="device",
            entity_id=demo_device.id,
            action="DEVICE_PAIRED",
            metadata={"demo": True},
        )

    # 4. Idempotently get or create Caregiver Relationship
    rel = (
        db.query(CaregiverRelationship)
        .filter(
            CaregiverRelationship.user_id == demo_user.id,
            CaregiverRelationship.caregiver_user_id == demo_cg.id,
        )
        .first()
    )
    if not rel:
        rel = CaregiverRelationship(
            user_id=demo_user.id,
            caregiver_user_id=demo_cg.id,
            status="active",
            accepted_at=datetime.now(timezone.utc),
        )
        db.add(rel)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=demo_user.id,
            entity_type="caregiver_relationship",
            entity_id=rel.id,
            action="CAREGIVER_LINK_ESTABLISHED",
            metadata={"demo": True},
        )
    elif rel.status != "active":
        rel.status = "active"
        rel.revoked_at = None
        db.flush()

    target_user = demo_cg if payload.role == "caregiver" else demo_user

    record_audit_event(
        db,
        actor_user_id=target_user.id,
        entity_type="user",
        entity_id=target_user.id,
        action="USER_LOGGED_IN",
        metadata={"demo_login": True, "role": target_user.role},
    )
    refresh_raw = _issue_refresh_token(db, target_user.id)
    db.commit()
    db.refresh(target_user)

    token = create_access_token(
        subject=target_user.id,
        email=target_user.email,
        role=target_user.role,
        secret_key=settings.auth_secret_key,
        expires_minutes=settings.access_token_expire_minutes,
    )
    return AuthOut(token=token, refresh_token=refresh_raw, user=UserOut.model_validate(target_user))



@router.post("/auth/refresh", response_model=AuthOut, tags=["auth"])
def refresh_session(payload: RefreshIn, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    if not auth_rate_limiter.allow(f"refresh:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many refresh attempts.")
    token_hash = hashlib.sha256(payload.refresh_token.encode("utf-8")).hexdigest()
    rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash).first()
    if not rt or rt.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or revoked refresh token.")
    exp = rt.expires_at if rt.expires_at.tzinfo else rt.expires_at.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired.")
    user = db.get(User, rt.user_id)
    if not user or user.account_status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active.")

    # Atomic rotation: only one concurrent request may consume a given refresh token
    now = datetime.now(timezone.utc)
    consumed = (
        db.query(RefreshToken)
        .filter(RefreshToken.id == rt.id, RefreshToken.revoked_at.is_(None))
        .update({"revoked_at": now}, synchronize_session=False)
    )
    if consumed != 1:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token already used or revoked.")
    new_refresh = _issue_refresh_token(db, user.id)
    record_audit_event(db, actor_user_id=user.id, entity_type="auth", entity_id=rt.id, action="AUTH_TOKEN_REFRESHED")
    db.commit()

    settings = get_settings()
    access = create_access_token(
        subject=user.id,
        email=user.email,
        role=user.role,
        secret_key=settings.auth_secret_key,
        expires_minutes=settings.access_token_expire_minutes,
    )
    return AuthOut(token=access, refresh_token=new_refresh, user=UserOut.model_validate(user))


@router.post("/auth/logout", tags=["auth"])
def logout(payload: RefreshIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.refresh_token.encode("utf-8")).hexdigest()
    rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash, RefreshToken.user_id == current_user.id).first()
    if rt and rt.revoked_at is None:
        rt.revoked_at = datetime.now(timezone.utc)
        record_audit_event(db, actor_user_id=current_user.id, entity_type="auth", entity_id=rt.id, action="AUTH_LOGOUT")
        db.commit()
    return {"ok": True}


@router.post("/auth/device-provision", response_model=DeviceProvisionOut, status_code=status.HTTP_201_CREATED, tags=["auth"])
def device_provision(payload: DeviceProvisionIn, request: Request, db: Session = Depends(get_db)):
    """Provision a passwordless mobile/cane device identity with per-device secret verification."""
    client_ip = request.client.host if request.client else "unknown"
    if not auth_rate_limiter.allow(f"provision:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many device provisioning attempts.")

    ident = payload.device_identifier.strip()
    existing = db.query(Device).filter(Device.device_identifier == ident).first()
    settings = get_settings()

    if existing:
        if existing.pairing_status != "paired":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Device has been revoked. Provision a new device.")
        if not existing.device_secret_hash or not payload.device_secret:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Valid device secret is required to restore this device.")
        provided_hash = hashlib.sha256(payload.device_secret.encode("utf-8")).hexdigest()
        if not hmac.compare_digest(existing.device_secret_hash, provided_hash):
            record_audit_event(
                db,
                actor_user_id=existing.owner_user_id,
                entity_type="device",
                entity_id=existing.id,
                action="DEVICE_PROVISION_DENIED",
            )
            db.commit()
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid device secret.")
        user = db.get(User, existing.owner_user_id)
        if not user or user.account_status != "active":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active.")
        existing.last_seen_at = datetime.now(timezone.utc)
        refresh_raw = _issue_refresh_token(db, user.id)
        record_audit_event(db, actor_user_id=user.id, entity_type="device", entity_id=existing.id, action="DEVICE_SESSION_RESTORED")
        db.commit()
        db.refresh(existing)
        token = create_access_token(
            subject=user.id,
            email=user.email,
            role=user.role,
            secret_key=settings.auth_secret_key,
            expires_minutes=settings.access_token_expire_minutes,
        )
        return DeviceProvisionOut(
            token=token,
            refresh_token=refresh_raw,
            user=UserOut.model_validate(user),
            device=DeviceOut.model_validate(existing),
            device_secret=None,
        )

    device_secret = secrets.token_urlsafe(32)
    secret_hash = hashlib.sha256(device_secret.encode("utf-8")).hexdigest()
    suffix = secrets.token_hex(6)
    user = User(
        email=f"device-{suffix}@device.navicane.local",
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role="user",
        full_name=payload.full_name.strip() or "NAVICANE User",
    )
    db.add(user)
    db.flush()

    device = Device(
        owner_user_id=user.id,
        device_identifier=ident,
        label=payload.label.strip() or "My NAVICANE",
        pairing_status="paired",
        device_secret_hash=secret_hash,
        last_seen_at=datetime.now(timezone.utc),
    )
    db.add(device)
    db.flush()
    refresh_raw = _issue_refresh_token(db, user.id)
    record_audit_event(
        db,
        actor_user_id=user.id,
        entity_type="device",
        entity_id=device.id,
        action="DEVICE_PROVISIONED",
        metadata={"device_identifier": ident},
    )
    db.commit()
    db.refresh(user)
    db.refresh(device)

    token = create_access_token(
        subject=user.id,
        email=user.email,
        role=user.role,
        secret_key=settings.auth_secret_key,
        expires_minutes=settings.access_token_expire_minutes,
    )
    return DeviceProvisionOut(
        token=token,
        refresh_token=refresh_raw,
        user=UserOut.model_validate(user),
        device=DeviceOut.model_validate(device),
        device_secret=device_secret,
    )


@router.get("/me", response_model=UserOut, tags=["users"])
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.post("/devices/pair", response_model=DeviceOut, status_code=status.HTTP_201_CREATED, tags=["devices"])
def pair_device(payload: DevicePairIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ident = payload.device_identifier.strip()
    existing = db.query(Device).filter(Device.device_identifier == ident).first()
    if existing:
        if existing.owner_user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Device is owned by another user.")
        return DeviceOut.model_validate(existing)

    device = Device(
        owner_user_id=current_user.id,
        device_identifier=ident,
        label=payload.label.strip() or "Navicane Device",
        pairing_status="paired",
    )
    db.add(device)
    db.flush()
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="device",
        entity_id=device.id,
        action="DEVICE_PAIRED",
    )
    db.commit()
    db.refresh(device)
    return DeviceOut.model_validate(device)


@router.get("/devices", response_model=list[DeviceOut], tags=["devices"])
def list_devices(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    devices = db.query(Device).filter(Device.owner_user_id == current_user.id).all()
    return [DeviceOut.model_validate(d) for d in devices]


@router.get("/devices/{device_id}", response_model=DeviceOut, tags=["devices"])
def get_device(device_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    if device.owner_user_id != current_user.id:
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="device",
            entity_id=device_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "GET /api/v1/devices/{device_id}"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    return DeviceOut.model_validate(device)


@router.post("/devices/{device_id}/revoke", response_model=DeviceOut, tags=["devices"])
def revoke_device(device_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    if device.owner_user_id != current_user.id:
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="device",
            entity_id=device_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "POST /api/v1/devices/{device_id}/revoke"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")

    device.pairing_status = "revoked"
    now = datetime.now(timezone.utc)
    db.query(RefreshToken).filter(RefreshToken.user_id == current_user.id, RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": now}, synchronize_session=False
    )
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="device",
        entity_id=device.id,
        action="DEVICE_REVOKED",
    )
    db.commit()
    db.refresh(device)
    return DeviceOut.model_validate(device)


@router.post("/devices/{device_id}/events", response_model=DeviceEventOut, status_code=status.HTTP_200_OK, tags=["devices"])
def ingest_device_event(
    device_id: str,
    payload: DeviceEventIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not auth_rate_limiter.allow(f"events:{current_user.id}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many device event requests.")

    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")
    if device.owner_user_id != current_user.id:
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="device",
            entity_id=device_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "POST /api/v1/devices/{device_id}/events"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")

    try:
        raw_dict = payload.model_dump(exclude_none=True)
        result = device_event_adapter.ingest_event(device_id=device_id, payload=raw_dict)
    except SosRoutingError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except EventValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    device.last_seen_at = datetime.now(timezone.utc)
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="device",
        entity_id=device_id,
        action="DEVICE_EVENT_INGESTED",
        metadata={
            "event_type": result["event_type"],
            "seq": result["seq"],
            "duplicate": result["duplicate"],
        },
    )
    db.commit()
    return DeviceEventOut(
        ok=result["ok"],
        device_id=result["device_id"],
        event_type=result["event_type"],
        seq=result["seq"],
        duplicate=result["duplicate"],
        message=result["message"],
    )


@router.post("/caregivers/invitations", response_model=CaregiverInviteOut, status_code=status.HTTP_201_CREATED, tags=["caregivers"])
def invite_caregiver(payload: CaregiverInviteIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cg_email = payload.caregiver_email.strip().lower()
    if "@" not in cg_email or "." not in cg_email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid caregiver_email is required.")
    if cg_email == current_user.email.lower():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot invite yourself as a caregiver.")

    now = datetime.now(timezone.utc)
    cg_user = db.query(User).filter(User.email == cg_email).first()
    if cg_user:
        active_rel = (
            db.query(CaregiverRelationship)
            .filter(
                CaregiverRelationship.user_id == current_user.id,
                CaregiverRelationship.caregiver_user_id == cg_user.id,
                CaregiverRelationship.status == "active",
            )
            .first()
        )
        if active_rel:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This caregiver is already active on your account.")

    existing_pending = (
        db.query(CaregiverInvitation)
        .filter(
            CaregiverInvitation.user_id == current_user.id,
            CaregiverInvitation.caregiver_email == cg_email,
            CaregiverInvitation.status == "pending",
        )
        .first()
    )
    if existing_pending:
        exp = existing_pending.expires_at if existing_pending.expires_at.tzinfo else existing_pending.expires_at.replace(tzinfo=timezone.utc)
        if exp >= now:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A pending invitation already exists for this email.")

    inv = CaregiverInvitation(
        user_id=current_user.id,
        caregiver_email=cg_email,
        invite_code=secrets.token_hex(4).upper(),
        status="pending",
        expires_at=now + timedelta(hours=24),
    )
    db.add(inv)
    db.flush()
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="caregiver_invitation",
        entity_id=inv.id,
        action="CAREGIVER_INVITED",
    )
    db.commit()
    db.refresh(inv)
    return CaregiverInviteOut.model_validate(inv)


@router.post("/caregivers/invitations/{invitation_id}/revoke", tags=["caregivers"])
def revoke_invitation(invitation_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = db.get(CaregiverInvitation, invitation_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    if inv.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to revoke this invitation.")
    if inv.status == "pending":
        inv.status = "revoked"
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="caregiver_invitation",
            entity_id=inv.id,
            action="CAREGIVER_INVITATION_REVOKED",
        )
        db.commit()
    return {"ok": True, "status": inv.status}


@router.post("/caregivers/invitations/{invitation_id}/accept", tags=["caregivers"])
def accept_invitation(invitation_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = db.get(CaregiverInvitation, invitation_id)
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    if inv.caregiver_email != current_user.email:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invitation belongs to another email.")
    exp = inv.expires_at if inv.expires_at.tzinfo else inv.expires_at.replace(tzinfo=timezone.utc)
    if inv.status != "pending" or exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Invitation is no longer valid.")

    now = datetime.now(timezone.utc)
    inv.status = "accepted"
    rel = (
        db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.user_id == inv.user_id, CaregiverRelationship.caregiver_user_id == current_user.id)
        .first()
    )
    if rel:
        rel.status = "active"
        rel.invited_at = inv.created_at
        rel.accepted_at = now
        rel.revoked_at = None
    else:
        db.add(
            CaregiverRelationship(
                user_id=inv.user_id,
                caregiver_user_id=current_user.id,
                status="active",
                invited_at=inv.created_at,
                accepted_at=now,
            )
        )

    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="caregiver_relationship",
        entity_id=inv.id,
        action="CAREGIVER_LINKED",
    )
    db.commit()
    return {"ok": True}


@router.post("/caregivers/{relationship_id}/revoke", tags=["caregivers"])
def revoke_caregiver(relationship_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rel = db.get(CaregiverRelationship, relationship_id)
    if not rel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Caregiver relationship not found.")
    if current_user.id not in (rel.user_id, rel.caregiver_user_id):
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="caregiver_relationship",
            entity_id=relationship_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "POST /api/v1/caregivers/{relationship_id}/revoke"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")

    if rel.status != "revoked":
        rel.status = "revoked"
        rel.revoked_at = datetime.now(timezone.utc)
        revoke_telegram_for_relationship(db, relationship_id=rel.id)
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="caregiver_relationship",
            entity_id=rel.id,
            action="CAREGIVER_REVOKED",
        )
        db.commit()
    return {"ok": True, "status": rel.status}


@router.get("/caregivers/invitations/pending", tags=["caregivers"])
def list_pending_invitations(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    sent = (
        db.query(CaregiverInvitation)
        .filter(CaregiverInvitation.user_id == current_user.id, CaregiverInvitation.status == "pending")
        .order_by(CaregiverInvitation.created_at.desc())
        .all()
    )
    received = (
        db.query(CaregiverInvitation, User)
        .join(User, User.id == CaregiverInvitation.user_id)
        .filter(
            CaregiverInvitation.caregiver_email == current_user.email,
            CaregiverInvitation.status == "pending",
        )
        .order_by(CaregiverInvitation.created_at.desc())
        .all()
    )
    return {
        "sent": [
            {
                "id": i.id,
                "caregiver_email": i.caregiver_email,
                "status": "expired" if (i.expires_at if i.expires_at.tzinfo else i.expires_at.replace(tzinfo=timezone.utc)) < now else i.status,
                "expires_at": i.expires_at.isoformat(),
            }
            for i in sent
        ],
        "received": [
            {
                "id": inv.id,
                "from_email": owner.email,
                "from_name": owner.full_name,
                "status": "expired" if (inv.expires_at if inv.expires_at.tzinfo else inv.expires_at.replace(tzinfo=timezone.utc)) < now else inv.status,
                "expires_at": inv.expires_at.isoformat(),
            }
            for inv, owner in received
        ],
    }


@router.get("/caregivers", tags=["caregivers"])
def list_caregivers(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(CaregiverRelationship, User)
        .join(User, User.id == CaregiverRelationship.caregiver_user_id)
        .filter(CaregiverRelationship.user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    )
    caregivers = []
    for rel, cg in rows:
        tg = db.query(TelegramLink).filter(TelegramLink.relationship_id == rel.id).first()
        pending_tok = (
            db.query(TelegramLinkToken)
            .filter(TelegramLinkToken.relationship_id == rel.id, TelegramLinkToken.status == "LINK_PENDING")
            .order_by(TelegramLinkToken.created_at.desc())
            .first()
        )
        if tg and tg.status == "LINKED":
            tg_state = "LINKED"
        elif pending_tok:
            tg_state = "LINK_PENDING"
        elif tg and tg.status in ("UNLINKED", "REVOKED"):
            tg_state = tg.status
        else:
            tg_state = "NOT_LINKED"
        caregivers.append(
            {
                "link_id": rel.id,
                "caregiver_id": cg.id,
                "email": cg.email,
                "full_name": cg.full_name,
                "telegram_status": tg_state,
                "telegram_username": tg.telegram_username if (tg and tg.status == "LINKED") else None,
                "linking_expires_at": pending_tok.expires_at.isoformat() if pending_tok else None,
            }
        )
    return {"caregivers": caregivers}


@router.post("/sos", response_model=SOSCreateOut, status_code=status.HTTP_201_CREATED, tags=["sos"])
def create_sos(payload: SOSCreateIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not auth_rate_limiter.allow(f"sos:{current_user.id}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many SOS requests.")
    if payload.device_id:
        device = db.get(Device, payload.device_id)
        if not device or device.owner_user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Device not owned by current user.")

    loc = payload.location
    created, session = create_sos_session(
        db,
        user_id=current_user.id,
        device_id=payload.device_id,
        trigger_source=payload.trigger_source,
        idempotency_key=payload.idempotency_key,
        latitude=loc.latitude if loc else None,
        longitude=loc.longitude if loc else None,
        accuracy_meters=loc.accuracy_meters if loc else None,
        captured_at=loc.captured_at if loc else None,
        location_source=loc.source if loc else "phone_gps",
    )
    if created:
        settings = get_settings()
        if settings.telegram_enabled and settings.telegram_bot_token:
            dispatch_pending_deliveries_for_session(db, session_id=session.id)
    return SOSCreateOut(created=created, session=SOSSessionOut.model_validate(session))


@router.get("/sos/history", response_model=list[SOSSessionOut], tags=["sos"])
def list_sos_history(
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    linked_user_ids = [
        r.user_id
        for r in db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.caregiver_user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    ]
    allowed_ids = [current_user.id, *linked_user_ids]
    sessions = (
        db.query(SOSSession)
        .filter(SOSSession.user_id.in_(allowed_ids))
        .order_by(SOSSession.started_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [SOSSessionOut.model_validate(s) for s in sessions]


@router.get("/sos/active", response_model=list[SOSSessionOut], tags=["sos"])
def list_active_sos(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    linked_user_ids = [
        r.user_id
        for r in db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.caregiver_user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    ]
    allowed_ids = [current_user.id, *linked_user_ids]
    sessions = (
        db.query(SOSSession)
        .filter(SOSSession.sharing_status == "ACTIVE", SOSSession.user_id.in_(allowed_ids))
        .order_by(SOSSession.started_at.desc())
        .all()
    )
    return [SOSSessionOut.model_validate(s) for s in sessions]


@router.get("/sos/{session_id}", response_model=SOSSessionOut, tags=["sos"])
def get_sos(session_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if not is_authorized_for_user(db, target_user_id=session.user_id, actor_user_id=current_user.id):
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="sos_session",
            entity_id=session_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "GET /api/v1/sos/{session_id}"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    return SOSSessionOut.model_validate(session)


@router.post("/sos/{session_id}/locations", response_model=LocationOut, status_code=status.HTTP_201_CREATED, tags=["locations"])
def submit_location(
    session_id: str,
    payload: LocationIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if session.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner can submit locations.")
    record = record_sos_location(
        db,
        session=session,
        actor_user_id=current_user.id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accuracy_meters=payload.accuracy_meters,
        captured_at=payload.captured_at,
        source=payload.source,
    )
    return LocationOut.model_validate(record)


@router.get("/sos/{session_id}/locations", response_model=list[LocationOut], tags=["locations"])
def list_locations(
    session_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if not is_authorized_for_user(db, target_user_id=session.user_id, actor_user_id=current_user.id):
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="sos_session",
            entity_id=session_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "GET /api/v1/sos/{session_id}"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    rows = (
        db.query(LocationRecord)
        .filter(LocationRecord.session_id == session_id)
        .order_by(LocationRecord.received_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [LocationOut.model_validate(r) for r in rows]


@router.post("/sos/{session_id}/stop", response_model=SOSStopOut, tags=["sos"])
def stop_sos_sharing(session_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if not is_authorized_for_user(db, target_user_id=session.user_id, actor_user_id=current_user.id):
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="sos_session",
            entity_id=session_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "GET /api/v1/sos/{session_id}"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    already_stopped, updated = stop_location_sharing(db, session=session, actor_user_id=current_user.id)
    return SOSStopOut(already_stopped=already_stopped, session=SOSSessionOut.model_validate(updated))


@router.get("/sos/{session_id}/deliveries", response_model=list[DeliveryOut], tags=["sos"])
def list_session_deliveries(session_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if not is_authorized_for_user(db, target_user_id=session.user_id, actor_user_id=current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    rows = (
        db.query(NotificationDelivery)
        .filter(NotificationDelivery.session_id == session_id)
        .order_by(NotificationDelivery.created_at.desc())
        .all()
    )
    return [DeliveryOut.model_validate(r) for r in rows]


@router.get("/deliveries", response_model=list[DeliveryOut], tags=["deliveries"])
def list_all_deliveries(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    linked_user_ids = [
        r.user_id
        for r in db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.caregiver_user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    ]
    allowed_ids = [current_user.id, *linked_user_ids]
    rows = (
        db.query(NotificationDelivery)
        .join(SOSSession, SOSSession.id == NotificationDelivery.session_id)
        .filter(SOSSession.user_id.in_(allowed_ids))
        .order_by(NotificationDelivery.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [DeliveryOut.model_validate(r) for r in rows]


@router.post("/telegram/link", response_model=TelegramLinkOut, status_code=status.HTTP_201_CREATED, tags=["telegram"])
def start_telegram_link(
    payload: TelegramLinkIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not auth_rate_limiter.allow(f"tg_link:{current_user.id}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many linking requests.")
    try:
        raw_token, token_row, deep_link = create_linking_token(
            db, owner_user_id=current_user.id, relationship_id=payload.relationship_id
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return TelegramLinkOut(
        relationship_id=payload.relationship_id,
        linking_code=raw_token,
        status=token_row.status,
        expires_at=token_row.expires_at,
        deep_link=deep_link,
    )


@router.get("/telegram/status", tags=["telegram"])
def telegram_status(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = get_settings()
    rels = (
        db.query(CaregiverRelationship)
        .filter(
            (CaregiverRelationship.user_id == current_user.id) | (CaregiverRelationship.caregiver_user_id == current_user.id)
        )
        .all()
    )
    links = []
    for rel in rels:
        tg = db.query(TelegramLink).filter(TelegramLink.relationship_id == rel.id).first()
        links.append(
            {
                "relationship_id": rel.id,
                "relationship_status": rel.status,
                "telegram_status": tg.status if tg else "NOT_LINKED",
                "linked_at": tg.linked_at.isoformat() if (tg and tg.status == "LINKED") else None,
            }
        )
    return {
        "enabled": settings.telegram_enabled,
        "configured": bool(settings.telegram_enabled and settings.telegram_bot_token),
        "mode": settings.telegram_mode,
        "bot_username": settings.telegram_bot_username or None,
        "links": links,
    }


@router.post("/telegram/unlink/{relationship_id}", tags=["telegram"])
def unlink_telegram_endpoint(
    relationship_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        unlink_telegram(db, actor_user_id=current_user.id, relationship_id=relationship_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return {"ok": True, "status": "UNLINKED"}


@router.post("/telegram/webhook", tags=["telegram"])
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    if not settings.telegram_webhook_secret:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Telegram webhook secret is not configured.")
    if not x_telegram_bot_api_secret_token or not hmac.compare_digest(
        x_telegram_bot_api_secret_token, settings.telegram_webhook_secret
    ):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Telegram webhook secret.")

    update = await request.json()
    if not isinstance(update, dict) or "update_id" not in update:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Telegram update payload.")

    result = process_telegram_update(db, update=update)
    return {"ok": True, "result": result}


@router.get("/dashboard/summary", tags=["dashboard"])
def dashboard_summary(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    devices = db.query(Device).filter(Device.owner_user_id == current_user.id).order_by(Device.created_at.desc()).all()
    latest_last_seen = max((d.last_seen_at for d in devices if d.last_seen_at is not None), default=None)

    linked_user_ids = [
        r.user_id
        for r in db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.caregiver_user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    ]
    allowed_ids = [current_user.id, *linked_user_ids]
    active_sessions = (
        db.query(SOSSession)
        .filter(SOSSession.sharing_status == "ACTIVE", SOSSession.user_id.in_(allowed_ids))
        .order_by(SOSSession.started_at.desc())
        .all()
    )
    latest_session = active_sessions[0] if active_sessions else (
        db.query(SOSSession).filter(SOSSession.user_id.in_(allowed_ids)).order_by(SOSSession.started_at.desc()).first()
    )

    latest_location = None
    latest_delivery = None
    if latest_session:
        latest_location = (
            db.query(LocationRecord)
            .filter(LocationRecord.session_id == latest_session.id)
            .order_by(LocationRecord.received_at.desc())
            .first()
        )
        latest_delivery = (
            db.query(NotificationDelivery)
            .filter(NotificationDelivery.session_id == latest_session.id)
            .order_by(NotificationDelivery.created_at.desc())
            .first()
        )

    active_caregivers = (
        db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    )
    tg_linked_count = (
        db.query(TelegramLink)
        .filter(
            TelegramLink.relationship_id.in_([c.id for c in active_caregivers]) if active_caregivers else False,
            TelegramLink.status == "LINKED",
        )
        .count()
        if active_caregivers
        else 0
    )

    pending_inv_count = (
        db.query(CaregiverInvitation)
        .filter(CaregiverInvitation.user_id == current_user.id, CaregiverInvitation.status == "pending")
        .count()
    )

    settings = get_settings()
    return {
        "user": UserOut.model_validate(current_user),
        "device_count": len(devices),
        "latest_device_last_seen_at": latest_last_seen.isoformat() if latest_last_seen else None,
        "active_sos_count": len(active_sessions),
        "active_sos": SOSSessionOut.model_validate(active_sessions[0]) if active_sessions else None,
        "latest_sos": SOSSessionOut.model_validate(latest_session) if latest_session else None,
        "latest_location": LocationOut.model_validate(latest_location) if latest_location else None,
        "caregiver_count": len(active_caregivers),
        "pending_invitation_count": pending_inv_count,
        "telegram_linked_count": tg_linked_count,
        "telegram_configured": bool(settings.telegram_enabled and settings.telegram_bot_token),
        "latest_delivery": DeliveryOut.model_validate(latest_delivery) if latest_delivery else None,
    }


@router.get("/audit", tags=["audit"])
def list_audit_events(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(AuditEvent)
        .filter(AuditEvent.actor_user_id == current_user.id)
        .order_by(AuditEvent.created_at.desc())
        .limit(100)
        .all()
    )
    return {
        "events": [
            {
                "id": e.id,
                "entity_type": e.entity_type,
                "entity_id": e.entity_id,
                "action": e.action,
                "created_at": e.created_at.isoformat(),
            }
            for e in rows
        ]
    }


@router.get("/profile/emergency", response_model=EmergencyProfileOut, tags=["profile"])
def get_emergency_profile(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.query(EmergencyProfile).filter(EmergencyProfile.user_id == current_user.id).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency profile not configured.")
    return EmergencyProfileOut.model_validate(profile)


@router.put("/profile/emergency", response_model=EmergencyProfileOut, tags=["profile"])
def upsert_emergency_profile(
    payload: EmergencyProfileIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.query(EmergencyProfile).filter(EmergencyProfile.user_id == current_user.id).first()
    if not profile:
        profile = EmergencyProfile(
            user_id=current_user.id,
            full_name=payload.full_name,
            blood_group=payload.blood_group,
            primary_contact_name=payload.primary_contact_name,
            primary_contact_phone=payload.primary_contact_phone,
            secondary_contact_name=payload.secondary_contact_name.strip() if payload.secondary_contact_name else None,
            secondary_contact_phone=payload.secondary_contact_phone,
            medical_notes=payload.medical_notes.strip() if payload.medical_notes else None,
            caregiver_notes=payload.caregiver_notes.strip() if payload.caregiver_notes else None,
        )
        db.add(profile)
    else:
        profile.full_name = payload.full_name
        profile.blood_group = payload.blood_group
        profile.primary_contact_name = payload.primary_contact_name
        profile.primary_contact_phone = payload.primary_contact_phone
        profile.secondary_contact_name = payload.secondary_contact_name.strip() if payload.secondary_contact_name else None
        profile.secondary_contact_phone = payload.secondary_contact_phone
        profile.medical_notes = payload.medical_notes.strip() if payload.medical_notes else None
        profile.caregiver_notes = payload.caregiver_notes.strip() if payload.caregiver_notes else None

    current_user.full_name = payload.full_name
    db.flush()
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="emergency_profile",
        entity_id=profile.id,
        action="EMERGENCY_PROFILE_UPDATED",
    )
    db.commit()
    db.refresh(profile)
    return EmergencyProfileOut.model_validate(profile)


@router.get("/sos/{session_id}/emergency-profile", response_model=EmergencyProfileOut, tags=["sos"])
def get_sos_emergency_profile(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = db.get(SOSSession, session_id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SOS session not found.")
    if not is_authorized_for_user(db, target_user_id=session.user_id, actor_user_id=current_user.id):
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="sos_session",
            entity_id=session_id,
            action="AUTHZ_DENIED",
            metadata={"endpoint": "GET /api/v1/sos/{session_id}/emergency-profile"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")
    profile = db.query(EmergencyProfile).filter(EmergencyProfile.user_id == session.user_id).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency profile not configured.")
    return EmergencyProfileOut.model_validate(profile)


@router.delete("/profile/emergency", tags=["profile"])
def delete_emergency_profile(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.query(EmergencyProfile).filter(EmergencyProfile.user_id == current_user.id).first()
    if not profile:
        return {"ok": True, "deleted": False}
    profile_id = profile.id
    db.delete(profile)
    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="emergency_profile",
        entity_id=profile_id,
        action="EMERGENCY_PROFILE_DELETED",
    )
    db.commit()
    return {"ok": True, "deleted": True}


@router.post("/telegram/test-alert", response_model=TelegramTestAlertOut, tags=["telegram"])
def send_telegram_test_alert(
    payload: TelegramTestAlertIn | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not auth_rate_limiter.allow(f"tg_test:{current_user.id}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many test alert attempts.")

    rel_query = db.query(CaregiverRelationship).filter(
        CaregiverRelationship.user_id == current_user.id,
        CaregiverRelationship.status == "active",
    )
    if payload and payload.relationship_id:
        rel_query = rel_query.filter(CaregiverRelationship.id == payload.relationship_id)
    relationships = rel_query.all()
    if not relationships:
        return TelegramTestAlertOut(
            ok=False,
            delivered_count=0,
            failed_count=0,
            message="No active caregiver relationships found.",
            results=[],
        )

    client = get_bot_client()
    results: list[dict] = []
    delivered = 0
    failed = 0
    owner_name = current_user.full_name.strip() or current_user.email

    for rel in relationships:
        link = (
            db.query(TelegramLink)
            .filter(TelegramLink.relationship_id == rel.id, TelegramLink.status == "LINKED")
            .first()
        )
        if not link:
            failed += 1
            results.append(
                {
                    "relationship_id": rel.id,
                    "status": "FAILED",
                    "error": "Telegram is not linked for this caregiver.",
                }
            )
            continue

        send_res = client.send_message(
            chat_id=link.telegram_chat_id,
            text=(
                f"NAVICANE Test Alert\n"
                f"Owner: {owner_name}\n"
                "Your Telegram caregiver link is active and verified. "
                "This is a test notification only (no emergency)."
            ),
        )
        if send_res.ok:
            delivered += 1
            results.append(
                {
                    "relationship_id": rel.id,
                    "status": "SENT",
                    "provider_ref": send_res.provider_ref,
                }
            )
        else:
            failed += 1
            results.append(
                {
                    "relationship_id": rel.id,
                    "status": "FAILED",
                    "error": send_res.error_message or send_res.error_category or "Telegram delivery failed.",
                }
            )

    record_audit_event(
        db,
        actor_user_id=current_user.id,
        entity_type="telegram",
        entity_id=current_user.id,
        action="TELEGRAM_TEST_ALERT",
        metadata={"delivered": delivered, "failed": failed},
    )
    db.commit()

    return TelegramTestAlertOut(
        ok=delivered > 0 and failed == 0,
        delivered_count=delivered,
        failed_count=failed,
        message=(
            f"Test alert delivered to {delivered} caregiver(s)."
            if delivered > 0 and failed == 0
            else f"Test alert delivered: {delivered}, failed: {failed}."
        ),
        results=results,
    )
