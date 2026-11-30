# NAVICANE — Phase Status Tracker

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**Status Labels (per v1.1 §0):**
- **Verified** — Tested on the actual target hardware or real service and supported by recorded evidence.
- **Implemented — verification pending** — Code exists, but the required physical/platform/service test has not yet been completed.
- **Blocked** — A hardware fact, product decision, access credential, API contract, or dependency is missing.
- **Not in scope** — Explicitly excluded from the agreed prototype.

---

## Phases 1–5 (Developer A Ownership)

| Phase | Scope | Current Status | Notes |
|---|---|---|---|
| **Phase 1** | Repository audit, hardware discovery & contract freeze | **Blocked** | Hardware inventory, pin map, sensor specs, and frozen BLE/API contracts not yet added to repo |
| **Phase 2** | ESP32 sensor acquisition & HAL | **Blocked** | Depends on Phase 1 hardware inventory & firmware setup |
| **Phase 3** | Obstacle detection, wall awareness & decision engine | **Blocked** | Depends on Phase 2 validated sensor readings |
| **Phase 4** | Local alert, button & feedback integration | **Blocked** | Depends on Phase 1 actuator/button specs & Phase 3 |
| **Phase 5** | BLE integration & Android/iOS companion apps | **Blocked** | Browser Web Bluetooth prototype exists (`src/devices/ble/ble.js`), but native Android/iOS apps and frozen BLE GATT contract are pending |

---

## Phases 6–10 (Developer B Ownership — `feature/phases-6-10`)

| Phase | Scope | Current Status | Prerequisites & Blockers | Key Deliverables |
|---|---|---|---|---|
| **Phase 6** | Backend, database & SOS orchestration | **Implemented — verification pending** (PostgreSQL-standardized; 14 isolated Pytest tests pass, 1 live PG test skipped); **Blocked** (Hardware ingestion & live Docker PG/Redis) | **Implemented & Hardened:** FastAPI `/api/v1/*` + OpenAPI, PostgreSQL-required config (`ALLOW_SQLITE_FOR_TESTS` for unit tests only), Alembic `0001`–`0003`, atomic refresh-token rotation + logout revocation, device/caregiver auth + IDOR protection, persisted SOS state machine + transition history, durable `scheduled_jobs` claiming/backoff/lease recovery, atomic stop-sharing race guard, `NotificationDelivery` persistence, observable Redis/fallback rate limiter (`/api/v1/health`), JSON correlation logging. **Blocked on this host:** Live PostgreSQL/Redis/Celery Docker execution (`docker`, `psql`, `redis-server` not installed locally) and `/api/v1/devices/{id}/events` (`501`, blocked by Dev A frozen BLE/device event contract). | FastAPI `/api/v1/*` + OpenAPI, PostgreSQL/Alembic schema & migrations, SOS state machine, durable scheduler/recovery, atomic stop, delivery/audit records, Pytest + PG integration suite |
| **Phase 7** | Telegram caregiver workflow & web app | **Implemented — verification pending** (18 backend Pytest tests pass including 4 Phase 7 Telegram workflow tests with `FakeTelegramClient`, plus Playwright E2E web dashboard against live FastAPI); **Pending Live Bot & Device Checks** | **Implemented:** Alembic `0004` (`telegram_link_tokens`, `telegram_links`, `telegram_update_receipts`), `backend/app/telegram/*` (official Telegram Bot API client, OpenStreetMap formatter, atomic single-use hashed linking tokens, webhook secret check + local dev `polling.py`, `/start`/`/help`/`/status`/`/location`/`/stop` & inline keyboard handlers, delivery dispatcher & stop/update race protection), CORS + `/api/v1/*` dashboard/history/deliveries/Telegram endpoints, and full API-backed React dashboard (`/dashboard`, `/devices`, `/caregivers`, `/sos/live`, `/locations`, `/deliveries`, `/profile`) preserving `Welcome.jsx`. **Pending:** Live `@BotFather` bot token delivery (`P7-31`) and real mobile browser GPS submission (`P7-32`). | Single-use caregiver linking codes, Telegram webhook/polling & inline stop control, delivery tracking, authenticated web dashboard reflecting backend truth (preserving existing landing page) |
| **Phase 8** | Security, privacy, reliability & failure recovery | **Implemented — verification pending** (25 backend Pytest tests pass including 7 Phase 8 security/IDOR/privacy/failure tests; threat model, failure matrix, backup/restore, incident response, and deferred register completed); **Blocked on Host / Upstream** (Live container pg_dump/pg_restore & physical BLE) | **Implemented & Hardened:** System threat model (`docs/THREAT_MODEL.md`), failure-mode matrix (`docs/FAILURE_MODE_TEST_MATRIX.md`), backup & restore procedure (`docs/BACKUP_AND_RESTORE.md`), incident response runbooks (`docs/INCIDENT_RESPONSE.md`), deferred integration register (`docs/DEFERRED_INTEGRATION_REGISTER.md`), password complexity validation (`RegisterIn`), 1MB request payload size limit (`RequestSizeLimitMiddleware`), automated location retention & cleanup module (`backend/app/core/cleanup.py`), and health endpoint worker/Telegram visibility. | Complete STRIDE threat model, IDOR & auth security suite, failure-mode test matrix, data retention policies, operational runbooks, backup/restore procedures |
| **Phase 9** | Full physical & E2E validation (Joint) | **Blocked** | **Prereq:** Phases 1–8 complete. **Blocker:** Physical ESP32 cane assembly, Android/iOS test phones, test Telegram bot. | E2E test report (`docs/REAL_WORLD_SCENARIO_TESTS.md`), failure scenario results, capability matrix |
| **Phase 10** | Release, deployment & handover | **Blocked** | **Prereq:** Phase 9 exit criteria passed. | Production backend/DB/worker/web deployment, Telegram webhook, smoke tests, user/caregiver guides, release tag |

---

## Pre-Phase Existing Baseline (Verified on `main` at `2710cd3`)

- **Landing Page & Auth UI (`src/features/sos/Welcome.jsx`, `Register.jsx`, `ForgotPassword.jsx`):** **Verified** (Playwright desktop/mobile responsive checks, `npm run build`).
- **Prototype Relay (`relay/server.mjs`):** **Verified** locally (`npm run test:relay` passes `/health`, `401` auth, `POST /trigger`, WS `/subscribe`).
