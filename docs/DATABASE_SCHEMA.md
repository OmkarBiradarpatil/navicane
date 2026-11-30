# NAVICANE — Database Schema & Migrations

**ORM:** SQLAlchemy 2.0 (`backend/app/db/models.py`)  
**Migrations:** Alembic (`backend/alembic/versions/`)  
**Target Production DB:** PostgreSQL 16 (₹0 open-source)  
**Isolated Test DB:** In-memory / temp SQLite in Pytest

## Migrations
1. `20261130_0001` (`20261130_0001_initial_schema.py`): Creates `users`, `devices`, `caregiver_invitations`, `caregiver_relationships`, `sos_sessions`, `location_records`, `notification_deliveries`, `scheduled_jobs`, `audit_events`.
2. `20261130_0002` (`20261130_0002_phase6_2_identity_audit.py`): Adds `users.account_status` (`active` | `suspended` | `disabled`), `devices.last_seen_at`, and `caregiver_relationships.{invited_at, accepted_at, revoked_at}`.

## Core Phase 6.2 Entities
- **`users`:** `id` (UUID PK), `email` (unique, normalized lowercase), `password_hash` (salted `scrypt`), `role` (`user` | `caregiver`), `full_name`, `account_status`, `created_at`, `updated_at`.
- **`devices`:** `id` (UUID PK), `owner_user_id` (FK -> `users.id`), `device_identifier` (unique, contract-neutral), `label`, `pairing_status` (`paired` | `revoked`), `firmware_version`, `last_seen_at`, `created_at`, `updated_at`.
- **`caregiver_invitations`:** `id`, `user_id` (FK), `caregiver_email`, `invite_code` (unique), `status` (`pending` | `accepted` | `revoked` | `expired`), `expires_at`, `created_at`.
- **`caregiver_relationships`:** `id`, `user_id` (FK), `caregiver_user_id` (FK), `status` (`active` | `revoked`), `invited_at`, `accepted_at`, `revoked_at`, `created_at`, unique `(user_id, caregiver_user_id)`.
- **`audit_events`:** `id`, `actor_user_id` (FK), `entity_type`, `entity_id`, `action`, `metadata_json`, `created_at`. Never logs passwords or tokens.

## Migration & Test Commands
```bash
cd backend
alembic upgrade head
.venv/Scripts/python.exe -m pytest -v
```
