# NAVICANE — Phases 6–10 Repository Audit

**Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**Branch:** `feature/phases-6-10` (branched from `main` at `2710cd3`)  
**Scope:** Backend, Database, SOS Orchestration, Telegram Caregiver Workflow, Web Dashboard, Security/Reliability, E2E Validation, and Release (Phases 6–10).

---

## 1. Existing Architecture & Technology Stack (Verified)

| Layer | Current Implementation | Location | Notes |
|---|---|---|---|
| **Frontend / Web App** | React `18.3.1`, Vite `5.4.11`, `lucide-react` `0.454.0` | `src/` | Hash router (`src/app/router.jsx`), Context + `localStorage` (`src/store/store.jsx`), custom CSS (`src/styles/styles.css`) |
| **PWA / Offline** | Web App Manifest + Network-first Service Worker (`navicane-v1`) | `public/manifest.webmanifest`, `public/sw.js` | Caches GET requests; falls back to `./index.html` |
| **Backend / Relay** | Dependency-free Node.js `>=18` HTTP + raw RFC 6455 WebSocket server | `relay/server.mjs` | Uses `node:http`, `node:crypto`, `node:fs`, global `fetch` |
| **Database** | None (flat JSON file `relay/.auth-users.json` for local auth users only) | `relay/server.mjs` | No PostgreSQL, no SQLAlchemy/Alembic, no persisted SOS/location/audit tables |
| **Job Queue / Scheduler** | None | — | No Celery/Redis or durable background scheduler |
| **Telegram Integration** | None | — | Not yet implemented |
| **Native Mobile Apps** | None in repository | — | Browser Web Bluetooth (`src/devices/ble/ble.js`) only; no Android Kotlin or iOS CoreBluetooth project yet |
| **ESP32 Firmware** | None in repository | — | Developer A ownership (Phases 1–5) |
| **Deployment** | GitHub Pages (`.github/workflows/deploy.yml`) + Render Blueprint (`render.yaml`) | Root | Builds `dist/` on push to `main`; Render deploys `relay/` |
| **Automated Tests** | Relay integration script (`npm run test:relay`) | `tests/integration/verify-relay.mjs` | Tests `/health`, `401` on `/trigger`, `200` on `/trigger`, and WebSocket `/subscribe` |

---

## 2. Existing Working Features (To Preserve)

1. **Completed Landing & Authentication UI (`src/features/sos/Welcome.jsx`, `src/styles/styles.css`):**
   - Cropped image-based Navicane hero (`public/brand/navicane-hero.png`), cloudy topbar with `public/brand/navicane-logo.png`, interactive Support modal, User/Caregiver role toggle, email/password inputs with visibility toggle, validation, and links to `/auth/register` and `/auth/forgot-password`.
   - Mobile-first `450px` centered frame on desktop. **Must not be redesigned or broken.**
2. **Authentication Endpoints (`relay/server.mjs`, `src/services/authService.js`):**
   - `POST /auth/register`, `POST /auth/login`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/me`, `POST /auth/logout` using `scryptSync`, `timingSafeEqual`, and HMAC-SHA256 tokens.
   - Optional Supabase GoTrue REST + Google OAuth support when `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are set.
3. **Role-Based Routes & SOS Prototype Flows:**
   - Caregiver Console (`src/features/caregiver/CaregiverDashboard.jsx`), User Home/Countdown/Alert/Contacts/History/Settings, and `?demo=1#/home` demo mode.
4. **Relay WebSocket & Resend Email (`relay/server.mjs`):**
   - `GET /health`, `POST /trigger?token=...` (WS broadcast), `WS /subscribe?token=...`, `POST /alert?token=...` (Resend API).

---

## 3. Gap Analysis Against `NAVICANE_Unified_Implementation_Plan_v1.1.md` (Phases 6–10)

| v1.1 Requirement | Current State | Gap / Action Needed |
|---|---|---|
| **Versioned APIs (`/api/v1/*`) & OpenAPI** | Legacy unversioned endpoints (`/auth/*`, `/trigger`, `/alert`, `/health`) | Design and implement `/api/v1/*` with OpenAPI schema while preserving existing relay compatibility during transition |
| **PostgreSQL + Migrations** | No relational DB; `localStorage` in browser, `.auth-users.json` on relay | Introduce PostgreSQL + migrations for users, devices, caregiver links, SOS sessions, locations, delivery records, and audit logs |
| **Persisted SOS State Machine** | Client-side countdown + stateless relay broadcast | Implement `IDLE -> STARTING -> ACTIVE -> ACTIVE_WITH_DEGRADED_LOCATION -> STOPPING -> STOPPED` on backend |
| **Event Idempotency & Deduplication** | None | Deduplicate by `(deviceId, eventId, sequence)` so repeated BLE/mobile retries never create duplicate SOS sessions |
| **Durable 10-Minute Location Scheduler** | None | Add durable job queue/worker (e.g. Celery + Redis or DB-backed durable jobs) that survives restarts and re-checks state before every send |
| **Atomic Stop-Location-Sharing** | None | Implement authorized, idempotent `POST /api/v1/sos/{id}/stop` and Telegram inline callback that invalidates future scheduled jobs without falsely resolving the emergency |
| **Telegram Caregiver Workflow** | None | Implement short-lived single-use linking codes, Telegram webhook, initial SOS alert, 10-min location updates, authorized stop control, and delivery/error logging |
| **Device Ownership & Caregiver Links** | No device table; contacts stored in browser `localStorage` | Backend-authoritative device registration, pairing, and caregiver invitation/acceptance |
| **Rate Limiting & Structured Logging** | None | Add per-IP/user rate limits and structured JSON logging without secret leakage |

---

## 4. Technical Debt & Risks

1. **In-Memory & File-Backed State:** `relay/server.mjs` stores password reset codes in an in-memory `Map` and users in a flat JSON file (`relay/.auth-users.json`). This is not safe for multi-worker concurrency or production persistence.
2. **Client-Side Source of Truth:** Contacts, alert history, and SOS triggers currently live in browser `localStorage` (`opensos.state.v1` / `navicane.state.v1`). Per v1.1, the backend must become the authoritative source of truth.
3. **Query-String Token Auth on Relay:** `/trigger?token=...` and `/subscribe?token=...` pass a shared static `TOKEN` in the URL query string. Production `/api/v1/*` must use per-user/per-device bearer/HMAC credentials.
4. **Cross-Team Contract Dependency (Phases 1–5):** BLE UUIDs, device identity format, event schema (`schemaVersion`, `deviceId`, `eventId`, `sequence`, `eventType`), and mobile location background behavior are not yet frozen by Developer A.

---

## 5. Recommended Next Steps

1. **Freeze Shared Contracts with Developer A:** Agree on `docs/API_CONTRACT.md` and `docs/BLE_PROTOCOL.md` schemas (device identity, `eventId`, `sequence`, `SOS_PRESSED` / `ASSISTANT_PRESSED` semantics).
2. **First Phase 6 Implementation Task:** Establish the authoritative backend project structure (`backend/`) with PostgreSQL schema + migrations (users, devices, caregiver links, SOS sessions, location records, notification deliveries, audit events) and OpenAPI `/api/v1/health` + auth foundation, without breaking the existing `relay/server.mjs` or landing page.
