import logging
from datetime import datetime, timedelta, timezone
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.core.config import get_settings
from app.db.models import CaregiverRelationship, NotificationDelivery, SOSSession, ScheduledJobRecord
from app.sos.state_machine import can_dispatch_scheduled_update

logger = logging.getLogger("navicane.scheduler")

MAX_JOB_ATTEMPTS = 3
LEASE_SECONDS = 60


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def claim_due_jobs(
    db: Session,
    *,
    worker_id: str,
    limit: int = 10,
    lease_seconds: int = LEASE_SECONDS,
    now: datetime | None = None,
) -> list[ScheduledJobRecord]:
    """
    Discover due PENDING jobs or expired-lease RUNNING jobs and claim them atomically.
    Uses SELECT ... FOR UPDATE SKIP LOCKED on PostgreSQL, and atomic conditional
    UPDATE ... WHERE on SQLite.
    """
    current = now or datetime.now(timezone.utc)
    lease_until = current + timedelta(seconds=lease_seconds)

    query = db.query(ScheduledJobRecord).filter(
        or_(
            (ScheduledJobRecord.status == "PENDING") & (ScheduledJobRecord.run_at <= current),
            (ScheduledJobRecord.status == "RUNNING") & (ScheduledJobRecord.locked_until < current),
        )
    ).order_by(ScheduledJobRecord.run_at.asc())

    if db.bind and db.bind.dialect.name == "postgresql":
        query = query.with_for_update(skip_locked=True)

    candidates = query.limit(limit).all()
    claimed: list[ScheduledJobRecord] = []

    for job in candidates:
        updated = (
            db.query(ScheduledJobRecord)
            .filter(
                ScheduledJobRecord.id == job.id,
                or_(
                    ScheduledJobRecord.status == "PENDING",
                    (ScheduledJobRecord.status == "RUNNING") & (ScheduledJobRecord.locked_until < current),
                ),
            )
            .update(
                {
                    "status": "RUNNING",
                    "locked_by": worker_id,
                    "locked_until": lease_until,
                    "last_attempted_at": current,
                    "updated_at": current,
                },
                synchronize_session=False,
            )
        )
        if updated == 1:
            db.expire(job)
            claimed.append(db.get(ScheduledJobRecord, job.id))

    db.commit()
    return claimed


def process_claimed_job(
    db: Session,
    *,
    job_id: str,
    worker_id: str,
    simulate_transient_error: str | None = None,
    now: datetime | None = None,
) -> dict:
    """
    Execute a claimed scheduled job.
    CRITICAL: Re-checks committed SOSSession.sharing_status == 'ACTIVE' immediately
    before creating delivery records or scheduling the next 10-minute job.
    """
    current = now or datetime.now(timezone.utc)
    job = db.get(ScheduledJobRecord, job_id)
    if not job:
        return {"processed": False, "reason": "job_not_found"}

    # Stop/update race guard: if sharing is stopped, cancel job and do NOT dispatch
    if not can_dispatch_scheduled_update(db, job.session_id):
        job.status = "CANCELLED"
        job.locked_by = None
        job.locked_until = None
        job.updated_at = current
        record_audit_event(
            db,
            actor_user_id=None,
            entity_type="scheduled_job",
            entity_id=job.id,
            action="JOB_CANCELLED_ON_STOP",
            metadata={"session_id": job.session_id, "worker_id": worker_id},
        )
        db.commit()
        logger.info("Job cancelled because sharing stopped", extra={"session_id": job.session_id, "job_id": job.id})
        return {"processed": False, "reason": "sharing_stopped"}

    if simulate_transient_error:
        job.attempts += 1
        job.last_error = simulate_transient_error
        job.locked_by = None
        job.locked_until = None
        job.updated_at = current
        if job.attempts >= MAX_JOB_ATTEMPTS:
            job.status = "FAILED"
            record_audit_event(
                db,
                actor_user_id=None,
                entity_type="scheduled_job",
                entity_id=job.id,
                action="JOB_FAILED_PERMANENTLY",
                metadata={"session_id": job.session_id, "attempts": job.attempts},
            )
        else:
            backoff_seconds = 30 * (2 ** (job.attempts - 1))
            job.status = "PENDING"
            job.run_at = current + timedelta(seconds=backoff_seconds)
        db.commit()
        return {"processed": False, "reason": "transient_error", "attempts": job.attempts, "status": job.status}

    session = db.get(SOSSession, job.session_id)
    if not session or session.sharing_status != "ACTIVE":
        job.status = "CANCELLED"
        db.commit()
        return {"processed": False, "reason": "sharing_stopped"}

    # Create persisted PENDING delivery records for active caregivers (Phase 7 executes Telegram send)
    active_links = (
        db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.user_id == session.user_id, CaregiverRelationship.status == "active")
        .all()
    )
    deliveries_created = 0
    for rel in active_links:
        idem = f"{job.id}:{rel.caregiver_user_id}"
        exists = db.query(NotificationDelivery).filter(NotificationDelivery.idempotency_key == idem).first()
        if not exists:
            db.add(
                NotificationDelivery(
                    session_id=session.id,
                    caregiver_user_id=rel.caregiver_user_id,
                    channel="telegram",
                    message_type="LOCATION_UPDATE",
                    idempotency_key=idem,
                    status="PENDING",
                    attempt_count=0,
                )
            )
            deliveries_created += 1

    # Complete current job and durably schedule next 10-minute occurrence if still active
    settings = get_settings()
    next_run = current + timedelta(minutes=settings.sos_update_interval_minutes)
    job.status = "COMPLETED"
    job.attempts += 1
    job.completed_at = current
    job.locked_by = None
    job.locked_until = None
    job.updated_at = current

    next_idem = f"{session.id}:update:{next_run.isoformat()}"
    if not db.query(ScheduledJobRecord).filter(ScheduledJobRecord.idempotency_key == next_idem).first():
        db.add(
            ScheduledJobRecord(
                session_id=session.id,
                job_type="LOCATION_UPDATE",
                idempotency_key=next_idem,
                run_at=next_run,
                status="PENDING",
                attempts=0,
            )
        )
        session.next_update_at = next_run

    record_audit_event(
        db,
        actor_user_id=None,
        entity_type="scheduled_job",
        entity_id=job.id,
        action="JOB_COMPLETED",
        metadata={"session_id": session.id, "deliveries_queued": deliveries_created},
    )
    db.commit()

    if deliveries_created > 0 and settings.telegram_enabled and settings.telegram_bot_token:
        from app.telegram.dispatcher import dispatch_pending_deliveries_for_session
        dispatch_pending_deliveries_for_session(db, session_id=session.id)

    return {"processed": True, "deliveries_queued": deliveries_created, "next_run_at": next_run.isoformat()}


def recover_abandoned_jobs(db: Session, *, now: datetime | None = None) -> dict[str, int]:
    """
    Run on worker startup:
    1. Cancel PENDING/RUNNING jobs whose SOS session is already STOPPED.
    2. Reset expired-lease RUNNING jobs for ACTIVE sessions back to PENDING.
    """
    current = now or datetime.now(timezone.utc)
    stopped_session_ids = [
        r.id for r in db.query(SOSSession.id).filter(SOSSession.sharing_status == "STOPPED").all()
    ]
    cancelled = 0
    if stopped_session_ids:
        cancelled = (
            db.query(ScheduledJobRecord)
            .filter(
                ScheduledJobRecord.session_id.in_(stopped_session_ids),
                ScheduledJobRecord.status.in_(["PENDING", "RUNNING"]),
            )
            .update({"status": "CANCELLED", "locked_by": None, "locked_until": None, "updated_at": current}, synchronize_session=False)
        )

    recovered = (
        db.query(ScheduledJobRecord)
        .filter(
            ScheduledJobRecord.status == "RUNNING",
            ScheduledJobRecord.locked_until < current,
        )
        .update({"status": "PENDING", "locked_by": None, "locked_until": None, "updated_at": current}, synchronize_session=False)
    )

    if cancelled or recovered:
        record_audit_event(
            db,
            actor_user_id=None,
            entity_type="scheduler",
            entity_id="startup",
            action="SCHEDULER_RECOVERY",
            metadata={"cancelled": cancelled, "recovered": recovered},
        )
    db.commit()
    return {"cancelled": cancelled, "recovered": recovered}
