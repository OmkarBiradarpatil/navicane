# NAVICANE — Deferred Integration Register

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §0 & §13  
**Rule:** Honest reporting. Do not mark items resolved when only simulated or stubbed.

---

## Central Register of Deferred & Blocked Dependencies

| ID | Title & Scope | Phase | Current Status | Required Future Work | Blocking External Dependency |
|---|---|---|---|---|---|
| **D-01** | Live PostgreSQL + Redis + Celery verification | Phase 6 | **DEFERRED — INFRASTRUCTURE PENDING** | Run Alembic migrations against live PostgreSQL container, verify `SELECT ... FOR UPDATE SKIP LOCKED` concurrency, test live Celery worker task execution and lease recovery. | Host environment lacks Docker Engine / CLI, `psql`, and `redis-server`. |
| **D-02** | Developer A frozen BLE/device contract | Phases 1–5 | **BLOCKED — DEVELOPER A CONTRACT PENDING** | Freeze GATT service & characteristic UUIDs, device identity format, pairing/bonding policies, event sequence numbers, payload schemas, and ACK semantics in `docs/BLE_PROTOCOL.md`. Remove `ContractNotFrozenError` gating in `backend/app/events/adapter.py`. | Developer A has not delivered frozen BLE contracts or hardware specs. |
| **D-03** | Live Telegram delivery | Phase 7 | **PENDING — BOTFATHER CREDENTIALS** | Configure a real Telegram Bot token (`TELEGRAM_BOT_TOKEN`) from `@BotFather`, run webhook or `polling.py`, link a real caregiver Telegram account, and verify end-to-end alert and stop button execution. | Real Telegram bot token and target chat ID not provisioned. |
| **D-04** | Physical mobile GPS verification | Phase 7 | **PENDING — PHYSICAL DEVICE TESTING** | Test physical Android/iOS browser geolocation acquisition (`navigator.geolocation.getCurrentPosition`), evaluate background throttle limits, and submit coordinates to live backend. | Physical target mobile hardware and OS test execution required. |
| **D-05** | Phase 9 Joint Physical & E2E Validation | Phase 9 | **NOT STARTED — FUTURE PHASE** | Joint test with physical cane assembly, real sensors, Android/iOS companion apps, real Telegram bot, and field obstacle scenarios. | Phases 1–8 complete + physical cane hardware assembly. |
| **D-06** | Live PostgreSQL Backup & Restore Verification | Phase 8 | **DEFERRED — INFRASTRUCTURE PENDING** | Execute `pg_dump` and `pg_restore` against a live containerized PostgreSQL database as documented in `docs/BACKUP_AND_RESTORE.md`. | Docker / `pg_dump` tools absent on local development machine. |
| **D-07** | HttpOnly Cookie Auth Migration Assessment | Phase 8 | **DOCUMENTED RESIDUAL RISK** | Assess migration from localStorage token storage to HttpOnly `SameSite=Strict` cookies with CSRF tokens. Current architecture relies on localStorage with automatic refresh token rotation. | Evaluated in Phase 8 Threat Model; deferred to production deployment phase to avoid breaking existing mobile/relay integrations. |

---

## Maintenance Invariants
- No item on this register may be marked "RESOLVED" or "VERIFIED" without verifiable test artifacts or recorded hardware output.
- All code depending on deferred items must fail safely (e.g. `ContractNotFrozenError`, HTTP 501, or controlled in-memory fallback).
