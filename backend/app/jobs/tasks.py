import logging
from app.db.session import SessionLocal
from app.jobs.celery_app import celery_app
from app.jobs.scheduler import process_claimed_job, recover_abandoned_jobs

logger = logging.getLogger("navicane.jobs")


@celery_app.task(bind=True, max_retries=3, default_retry_delay=30)
def dispatch_location_update_task(self, session_id: str, job_id: str) -> dict:
    """
    Durable SOS location update task.
    Delegates to process_claimed_job which re-verifies committed DB sharing_status
    immediately before queuing any delivery records.
    """
    worker_id = f"celery:{self.request.id or 'local'}"
    with SessionLocal() as db:
        result = process_claimed_job(db, job_id=job_id, worker_id=worker_id)
        logger.info("task_finished", extra={"session_id": session_id, "job_id": job_id, "outcome": result.get("reason", "ok")})
        return result


@celery_app.task
def recover_jobs_task() -> dict:
    with SessionLocal() as db:
        return recover_abandoned_jobs(db)
