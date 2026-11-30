import logging
from datetime import datetime, timezone
from app.db.models import ScheduledJobRecord
from app.db.session import SessionLocal
from app.jobs.celery_app import celery_app
from app.sos.state_machine import can_dispatch_scheduled_update

logger = logging.getLogger("navicane.jobs")


@celery_app.task(bind=True, max_retries=3, default_retry_delay=30)
def dispatch_location_update_task(self, session_id: str, job_id: str | None = None) -> dict:
    """
    Durable SOS location update task.
    Redis/Celery is NOT the source of truth: always re-verify committed DB state
    immediately before dispatching any update (v1.1 §5.4).
    """
    with SessionLocal() as db:
        if not can_dispatch_scheduled_update(db, session_id):
            if job_id:
                job = db.get(ScheduledJobRecord, job_id)
                if job and job.status == "PENDING":
                    job.status = "CANCELLED"
                    job.updated_at = datetime.now(timezone.utc)
                    db.commit()
            logger.info("Skipped scheduled update: sharing stopped", extra={"session_id": session_id, "job_id": job_id})
            return {"dispatched": False, "reason": "sharing_stopped"}

        if job_id:
            job = db.get(ScheduledJobRecord, job_id)
            if job:
                job.status = "COMPLETED"
                job.attempts += 1
                job.updated_at = datetime.now(timezone.utc)
                db.commit()

        # Phase 7 will wire actual Telegram Bot API dispatch here
        logger.info("Verified active SOS sharing state for scheduled update", extra={"session_id": session_id, "job_id": job_id})
        return {"dispatched": True, "session_id": session_id}
