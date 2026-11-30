import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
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
    LocationRecord,
    NotificationDelivery,
    RefreshToken,
    SOSSession,
    User,
)
from app.db.session import check_db_health, get_db
from app.events.adapter import ContractNotFrozenError, DeviceEventAdapter
from app.sos.state_machine import create_sos_session, record_sos_location, stop_location_sharing
from app.api.v1.schemas import (
    AuthOut,
    CaregiverInviteIn,
    CaregiverInviteOut,
    DeliveryOut,
    DeviceOut,
    DevicePairIn,
    LocationIn,
    LocationOut,
    LoginIn,
    RefreshIn,
    RegisterIn,
    SOSCreateIn,
    SOSCreateOut,
    SOSSessionOut,
    SOSStopOut,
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
    return {
        "ok": True,
        "api_version": "v1",
        "database": "ok",
        "rate_limiter": auth_rate_limiter.status(),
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


@router.post("/devices/{device_id}/events", status_code=status.HTTP_501_NOT_IMPLEMENTED, tags=["devices"])
def ingest_device_event_stub(device_id: str, request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not auth_rate_limiter.allow(f"events:{current_user.id}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many device event requests.")
    try:
        device_event_adapter.ingest_event(device_id=device_id, payload={})
    except ContractNotFrozenError as exc:
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="device",
            entity_id=device_id,
            action="DEVICE_EVENT_CONTRACT_BLOCKED",
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail=str(exc))


@router.post("/caregivers/invitations", response_model=CaregiverInviteOut, status_code=status.HTTP_201_CREATED, tags=["caregivers"])
def invite_caregiver(payload: CaregiverInviteIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cg_email = payload.caregiver_email.strip().lower()
    if "@" not in cg_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid caregiver_email is required.")

    inv = CaregiverInvitation(
        user_id=current_user.id,
        caregiver_email=cg_email,
        invite_code=secrets.token_hex(4).upper(),
        status="pending",
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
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
        record_audit_event(
            db,
            actor_user_id=current_user.id,
            entity_type="caregiver_relationship",
            entity_id=rel.id,
            action="CAREGIVER_REVOKED",
        )
        db.commit()
    return {"ok": True, "status": rel.status}


@router.get("/caregivers", tags=["caregivers"])
def list_caregivers(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(CaregiverRelationship, User)
        .join(User, User.id == CaregiverRelationship.caregiver_user_id)
        .filter(CaregiverRelationship.user_id == current_user.id, CaregiverRelationship.status == "active")
        .all()
    )
    return {
        "caregivers": [
            {"link_id": rel.id, "caregiver_id": cg.id, "email": cg.email, "full_name": cg.full_name}
            for rel, cg in rows
        ]
    }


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
    return SOSCreateOut(created=created, session=SOSSessionOut.model_validate(session))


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
def list_locations(session_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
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
