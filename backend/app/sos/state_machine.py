from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.audit.service import record_audit_event
from app.core.config import get_settings
from app.db.models import (
    CaregiverRelationship,
    LocationRecord,
    NotificationDelivery,
    SOSSession,
    SOSSessionTransition,
    ScheduledJobRecord,
)


def classify_location(
    *,
    latitude: float | None,
    longitude: float | None,
    captured_at: datetime | None,
    now: datetime | None = None,
    freshness_seconds: int = 120,
) -> tuple[bool, str, str, datetime | None]:
    if latitude is None or longitude is None:
        return False, "UNAVAILABLE", "UNAVAILABLE", None
    if not (-90.0 <= latitude <= 90.0) or not (-180.0 <= longitude <= 180.0):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Coordinates out of range.")
    current = now or datetime.now(timezone.utc)
    cap = captured_at or current
    if cap.tzinfo is None:
        cap = cap.replace(tzinfo=timezone.utc)
    is_fresh = (current - cap).total_seconds() <= freshness_seconds
    return True, ("AVAILABLE" if is_fresh else "STALE"), ("FRESH" if is_fresh else "STALE"), cap


def create_sos_session(
    db: Session,
    *,
    user_id: str,
    device_id: str | None = None,
    trigger_source: str = "app",
    idempotency_key: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    accuracy_meters: float | None = None,
    captured_at: datetime | None = None,
    location_source: str = "phone_gps",
) -> tuple[bool, SOSSession]:
    if idempotency_key:
        existing = db.query(SOSSession).filter(SOSSession.idempotency_key == idempotency_key).first()
        if existing:
            return False, existing

    settings = get_settings()
    now = datetime.now(timezone.utc)
    next_update_at = now + timedelta(minutes=settings.sos_update_interval_minutes)

    valid_loc, availability, freshness, cap_dt = classify_location(
        latitude=latitude,
        longitude=longitude,
        captured_at=captured_at,
        now=now,
        freshness_seconds=settings.location_freshness_seconds,
    )
    emergency_status = "ACTIVE" if freshness == "FRESH" else "ACTIVE_WITH_DEGRADED_LOCATION"

    session = SOSSession(
        user_id=user_id,
        device_id=device_id,
        trigger_source=trigger_source,
        idempotency_key=idempotency_key,
        emergency_status=emergency_status,
        sharing_status="ACTIVE",
        location_availability=availability,
        started_at=now,
        next_update_at=next_update_at,
    )
    db.add(session)
    db.flush()

    if valid_loc:
        db.add(
            LocationRecord(
                session_id=session.id,
                latitude=latitude,
                longitude=longitude,
                accuracy_meters=accuracy_meters,
                captured_at=cap_dt,
                received_at=now,
                source=location_source,
                freshness=freshness,
            )
        )

    db.add(
        ScheduledJobRecord(
            session_id=session.id,
            job_type="LOCATION_UPDATE",
            idempotency_key=f"{session.id}:update:{next_update_at.isoformat()}",
            run_at=next_update_at,
            status="PENDING",
            attempts=0,
        )
    )

    db.add(
        SOSSessionTransition(
            session_id=session.id,
            from_status="STARTING",
            to_status=emergency_status,
            actor_user_id=user_id,
            reason="initial_sos_creation",
        )
    )

    active_caregivers = (
        db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.user_id == user_id, CaregiverRelationship.status == "active")
        .all()
    )
    for rel in active_caregivers:
        db.add(
            NotificationDelivery(
                session_id=session.id,
                caregiver_user_id=rel.caregiver_user_id,
                channel="telegram",
                message_type="SOS_INITIAL",
                idempotency_key=f"{session.id}:initial:{rel.caregiver_user_id}",
                status="PENDING",
                attempt_count=0,
            )
        )

    record_audit_event(
        db,
        actor_user_id=user_id,
        entity_type="sos_session",
        entity_id=session.id,
        action="SOS_SESSION_CREATED",
        metadata={"trigger_source": trigger_source, "emergency_status": emergency_status, "availability": availability},
    )
    db.commit()
    db.refresh(session)
    return True, session


def record_sos_location(
    db: Session,
    *,
    session: SOSSession,
    actor_user_id: str,
    latitude: float,
    longitude: float,
    accuracy_meters: float | None = None,
    captured_at: datetime | None = None,
    source: str = "phone_gps",
) -> LocationRecord:
    if session.sharing_status != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Location sharing is stopped for this session.")

    settings = get_settings()
    now = datetime.now(timezone.utc)
    _, availability, freshness, cap_dt = classify_location(
        latitude=latitude,
        longitude=longitude,
        captured_at=captured_at,
        now=now,
        freshness_seconds=settings.location_freshness_seconds,
    )

    record = LocationRecord(
        session_id=session.id,
        latitude=latitude,
        longitude=longitude,
        accuracy_meters=accuracy_meters,
        captured_at=cap_dt,
        received_at=now,
        source=source,
        freshness=freshness,
    )
    prev_status = session.emergency_status
    db.add(record)
    session.location_availability = availability
    session.emergency_status = "ACTIVE" if freshness == "FRESH" else "ACTIVE_WITH_DEGRADED_LOCATION"
    if prev_status != session.emergency_status:
        db.add(
            SOSSessionTransition(
                session_id=session.id,
                from_status=prev_status,
                to_status=session.emergency_status,
                actor_user_id=actor_user_id,
                reason=f"location_{freshness.lower()}",
            )
        )

    record_audit_event(
        db,
        actor_user_id=actor_user_id,
        entity_type="sos_session",
        entity_id=session.id,
        action="SOS_LOCATION_RECORDED",
        metadata={"freshness": freshness},
    )
    db.commit()
    db.refresh(record)
    return record


def stop_location_sharing(db: Session, *, session: SOSSession, actor_user_id: str) -> tuple[bool, SOSSession]:
    if session.sharing_status == "STOPPED":
        return True, session

    now = datetime.now(timezone.utc)
    # Keep emergency_status intact (not falsely marked resolved when sharing stops per v1.1 §5.4)
    session.sharing_status = "STOPPED"
    session.stopped_at = now
    session.stopped_by_user_id = actor_user_id
    session.next_update_at = None

    (
        db.query(ScheduledJobRecord)
        .filter(ScheduledJobRecord.session_id == session.id, ScheduledJobRecord.status.in_(["PENDING", "RUNNING"]))
        .update({"status": "CANCELLED", "locked_by": None, "locked_until": None, "updated_at": now}, synchronize_session=False)
    )

    db.add(
        SOSSessionTransition(
            session_id=session.id,
            from_status="ACTIVE",
            to_status="SHARING_STOPPED",
            actor_user_id=actor_user_id,
            reason="authorized_stop_sharing",
        )
    )

    record_audit_event(
        db,
        actor_user_id=actor_user_id,
        entity_type="sos_session",
        entity_id=session.id,
        action="SOS_SHARING_STOPPED",
        metadata={"stopped_at": now.isoformat()},
    )
    db.commit()
    db.refresh(session)
    return False, session


def can_dispatch_scheduled_update(db: Session, session_id: str) -> bool:
    session = db.get(SOSSession, session_id)
    return bool(session and session.sharing_status == "ACTIVE" and session.stopped_at is None)
