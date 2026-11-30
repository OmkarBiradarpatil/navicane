# NAVICANE — Durable Scheduler & Recovery

**Implementation:** `backend/app/jobs/scheduler.py`, `backend/app/jobs/celery_app.py`, `backend/app/jobs/tasks.py`

## Design Guarantees
- **Database as Source of Truth:** `scheduled_jobs` in PostgreSQL (SQLite in isolated tests) stores `run_at`, `status`, `attempts`, `locked_by`, `locked_until`, and `idempotency_key`. Redis/Celery is only the execution transport.
- **Claiming & Concurrency:** `claim_due_jobs` uses `SELECT ... FOR UPDATE SKIP LOCKED` on PostgreSQL and atomic conditional `UPDATE ... WHERE` on SQLite to prevent duplicate worker claims.
- **Lease Expiry & Worker Restart Recovery:** `recover_abandoned_jobs` resets `RUNNING` jobs with expired `locked_until` back to `PENDING` for active sessions, and cancels `PENDING`/`RUNNING` jobs for `STOPPED` sessions.
- **Bounded Retry & Backoff:** Transient failures increment `attempts` and reschedule with exponential backoff (`30s * 2^(attempts-1)`), marking `FAILED` permanently at `MAX_JOB_ATTEMPTS = 3`.
- **Stop/Update Race Protection:** `process_claimed_job` re-checks `can_dispatch_scheduled_update(db, session_id)` against committed DB state immediately before queuing any `NotificationDelivery` or next 10-minute job.
- **Telegram Delivery Dispatch (Phase 7):** When `TELEGRAM_ENABLED=true` and a bot token is configured (or when invoked with a `TelegramBotClient` in tests/runners), `dispatch_pending_deliveries_for_session` in `backend/app/telegram/dispatcher.py` sends `PENDING` `NotificationDelivery` rows only to active `CaregiverRelationship` + `LINKED` `TelegramLink` recipients, re-checking `can_dispatch_scheduled_update` immediately prior to `LOCATION_UPDATE` sends, and marks `SENT` only after Telegram confirms `ok: true` with a `message_id` (recording `FAILED` with `error_category` otherwise without closing the SOS session).
