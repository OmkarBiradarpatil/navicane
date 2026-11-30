# NAVICANE — Phase 6 Backend Architecture

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**Branch:** `feature/phases-6-10`  
**Cost Policy:** 100% Free & Open-Source (₹0)

---

## 1. Architecture Overview

The authoritative Phase 6 backend is implemented in `backend/app/` using **Python 3.13 + FastAPI + SQLAlchemy 2.0 + Alembic + Celery + Redis + PostgreSQL**, containerized with **Docker Compose** (`docker-compose.yml`).  
The existing Node.js prototype relay (`relay/server.mjs`) and completed React landing/auth UI (`src/`) are preserved untouched.

### Module Structure
- `backend/app/core/` — Pydantic settings (`config.py`) and `scrypt` + HMAC-SHA256 token security (`security.py`)
- `backend/app/db/` — SQLAlchemy engine/session (`session.py`), declarative `Base` (`base.py`), and 9 relational domain models (`models.py`)
- `backend/app/auth/` — Bearer token dependency and owner/active-caregiver authorization (`deps.py`)
- `backend/app/sos/` — Persisted SOS & location-sharing state machine (`state_machine.py`)
- `backend/app/audit/` — Audit event writer (`service.py`)
- `backend/app/jobs/` — Celery app (`celery_app.py`) and durable pre-send guarded task (`tasks.py`)
- `backend/app/api/v1/` — Pydantic schemas (`schemas.py`) and versioned `/api/v1/*` router (`router.py`)
- `backend/alembic/` — Alembic environment and initial migration (`20261130_0001_initial_schema.py`)

---

## 2. Relational Domain Models (`backend/app/db/models.py`)

1. `User` (`users`) — `id`, `email` (unique), `password_hash`, `role` (`user` | `caregiver`), `full_name`, timestamps.
2. `Device` (`devices`) — `id`, `owner_user_id` (FK), `device_identifier` (unique, contract-neutral), `label`, `pairing_status`, `firmware_version`.
3. `CaregiverInvitation` (`caregiver_invitations`) — `id`, `user_id` (FK), `caregiver_email`, `invite_code` (unique), `status`, `expires_at`.
4. `CaregiverRelationship` (`caregiver_relationships`) — `id`, `user_id` (FK), `caregiver_user_id` (FK), `status`, unique `(user_id, caregiver_user_id)`.
5. `SOSSession` (`sos_sessions`) — `id`, `user_id` (FK), `device_id` (FK), `trigger_source`, `idempotency_key` (unique), `emergency_status`, `sharing_status`, `location_availability`, `started_at`, `stopped_at`, `stopped_by_user_id`, `next_update_at`.
6. `LocationRecord` (`location_records`) — `id`, `session_id` (FK), `latitude`, `longitude`, `accuracy_meters`, `captured_at`, `received_at`, `source`, `freshness` (`FRESH` | `STALE` | `UNAVAILABLE`).
7. `NotificationDelivery` (`notification_deliveries`) — `id`, `session_id` (FK), `caregiver_user_id` (FK), `channel`, `status`, `attempt_count`, `last_error`.
8. `ScheduledJobRecord` (`scheduled_jobs`) — `id`, `session_id` (FK), `job_type`, `celery_task_id`, `run_at`, `status`, `attempts`.
9. `AuditEvent` (`audit_events`) — `id`, `actor_user_id` (FK), `entity_type`, `entity_id`, `action`, `metadata_json`, `created_at`.

---

## 3. Durable Scheduling & Recovery

- PostgreSQL (`scheduled_jobs` + `sos_sessions`) is the canonical source of truth — **not** Redis/Celery.
- Every `dispatch_location_update_task` re-verifies `can_dispatch_scheduled_update(db, session_id)` against the committed DB state immediately before sending.
- `stop_location_sharing` atomically sets `sharing_status = 'STOPPED'`, `next_update_at = None`, and cancels all `PENDING` `ScheduledJobRecord` rows without falsely marking `emergency_status` as resolved.

---

## 4. Reproducible Local Commands

```bash
# Run Pytest suite (isolated SQLite in-memory + temp Alembic DB)
cd backend && .venv/Scripts/python.exe -m pytest -v

# Start full PostgreSQL + Redis + FastAPI + Celery stack (Docker)
docker compose up --build
```
