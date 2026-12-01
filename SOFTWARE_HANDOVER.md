# NAVICANE — Authoritative Software Team Handover & Release Closure

**Final Branch:** `main`  
**Base Commit Before Handover:** `77d0f2c`  
**Release Tag Reference:** `v0.9.0-rc.1` (historical Phase 10 tag; software integration extended through `main`)  
**Software Budget:** ₹0.00 (Zero Commercial Spend)

---

## A. Software Architecture

- **Frontend (`src/`):** React 18 + Vite 5 PWA (`#/` hash routing), centralized `apiClient.js` with automatic JWT refresh rotation, MapLibre GL JS + OpenFreeMap (`liberty` vector style), native browser `locationEngine.js`, 5-stage emergency `Alert.jsx`, and `VirtualDeviceLab.jsx`.
- **Backend (`backend/`):** FastAPI (`app/main.py`, `app/api/v1/router.py`), SQLAlchemy ORM + Alembic migrations (`0001`–`0004`), PostgreSQL 16, Redis sliding-window rate limiter + Celery broker, durable `ScheduledJobRecord` 10-minute scheduler (`app/jobs/scheduler.py`), and `@NavicaneCareBot` Telegram integration (`app/telegram/`).
- **Mobile (`mobile/`):**
  - **Android (`mobile/android/`):** Kotlin `NavicaneBleManager.kt` (`FE60`–`FE65`, MTU `247`, sequence deduplication), `NavicaneApiClient.kt` (`HttpURLConnection`), and disk-backed `sos_offline_queue.json`. *(Note: `gradlew.bat` is not checked into `mobile/android/`; build requires local Android Studio / Gradle.)*
  - **iOS (`mobile/ios/`):** Swift `CoreBluetoothManager.swift` (`FE60`–`FE65`) and `NavicaneApiClient.swift` (`URLSession`). *(Build & background execution require macOS + Xcode + physical iPhone.)*
- **Firmware (`firmware/`):** C++14 hardware-independent HAL, median filter, sequential 4-ch ultrasonic scheduler, BLE GATT v1 JSON encoder (`telemetry_protocol.h`), and Arduino `.ino` sketch (`hardwareVerified = false`).

---

## B. Feature Implementation Status

| Feature | Directory / File | API / Contract | Database Dependency | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Auth & Shared Demo Login** | `backend/app/api/v1/router.py`, `src/services/authService.js` | `POST /api/v1/auth/register`, `login`, `demo-login`, `refresh`, `logout` | `users`, `refresh_tokens`, `audit_events` | **VERIFIED** |
| **Multi-Caregiver & Invitations** | `src/features/contacts/Contacts.jsx`, `ContactForm.jsx` | `GET /api/v1/caregivers`, `POST /caregivers/invitations`, `accept`, `revoke` | `caregiver_invitations`, `caregiver_relationships` | **VERIFIED** |
| **Telegram Bot (`@NavicaneCareBot`)** | `backend/app/telegram/` (`linking.py`, `dispatcher.py`, `polling.py`) | `POST /api/v1/telegram/link`, `unlink/{id}`, `GET /telegram/status` | `telegram_links`, `telegram_link_tokens`, `notification_deliveries` | **VERIFIED (Mocked CI; Local Polling Ready)** |
| **5-Stage SOS & Live Browser GPS** | `src/features/sos/Alert.jsx`, `src/services/locationEngine.js` | `POST /api/v1/sos`, `POST /sos/{id}/locations`, `POST /sos/{id}/stop` | `sos_sessions`, `location_records`, `sos_session_transitions` | **VERIFIED** |
| **10-Min Location Scheduler** | `backend/app/jobs/scheduler.py`, `src/features/sos/Alert.jsx` | `ScheduledJobRecord` + foreground 10m browser loop | `scheduled_job_records` | **VERIFIED (Scheduler Unit/E2E)** |
| **Interactive Mapping** | `src/components/maps/NavicaneMap.jsx`, `ActiveSos.jsx`, `LocationHistory.jsx` | `GET /api/v1/sos/{id}/locations`, OpenFreeMap `liberty` | `location_records` | **VERIFIED** |
| **Virtual Device Lab** | `src/features/virtual-lab/VirtualDeviceLab.jsx` | `POST /api/v1/sos`, `POST /api/v1/devices/{id}/events` | `devices`, `sos_sessions`, `location_records` | **VERIFIED** |
| **Physical ESP32 / Mobile BLE** | `firmware/`, `mobile/android/`, `mobile/ios/` | BLE GATT v1 (`0000FE60` / `FE61`–`FE65`) | `devices` | **BLOCKED ON HARDWARE SIGN-OFF** |

---

## C. Environment Configuration & Local Setup

### 1. Environment Variable Matrix (`backend/.env` and optional root `.env`)

| Variable | File | Req/Opt | Purpose | Safe Local Placeholder | Secret |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `APP_ENV` | `backend/.env` | Req | `development` enables demo login; `production` disables it | `development` | No |
| `DATABASE_URL` | `backend/.env` | Req | PostgreSQL 16 connection URI | `postgresql+psycopg://navicane:navicane@localhost:5432/navicane` | Yes |
| `REDIS_URL` | `backend/.env` | Req | Redis rate limiter & Celery broker | `redis://localhost:6379/0` | No |
| `AUTH_SECRET_KEY` | `backend/.env` | Req | JWT signing key (generate cryptographically random $\ge 32$ chars) | `openssl rand -hex 32` | Yes |
| `FRONTEND_ORIGIN` | `backend/.env` | Opt | Additional CORS allowlist origin | `http://127.0.0.1:5173` | No |
| `TELEGRAM_ENABLED` | `backend/.env` | Req | Enables Telegram Bot API dispatch | `true` | No |
| `TELEGRAM_BOT_TOKEN` | `backend/.env` | Req | `@BotFather` HTTP API token (never commit) | `<PRIVATE_BOTFATHER_TOKEN>` | Yes |
| `TELEGRAM_BOT_USERNAME` | `backend/.env` | Req | Bot username for `t.me` deep links | `NavicaneCareBot` | No |
| `TELEGRAM_MODE` | `backend/.env` | Req | `polling` (local) or `webhook` (public HTTPS) | `polling` | No |
| `TELEGRAM_WEBHOOK_SECRET` | `backend/.env` | Opt | Header secret for HTTPS webhook mode only | `openssl rand -hex 32` | Yes |
| `VITE_API_BASE_URL` | Root `.env` | Opt | FastAPI base URL for Vite frontend | `http://localhost:8000` | No |

### 2. Windows PowerShell Startup Commands
```powershell
# 1. Start PostgreSQL & Redis (or local services)
docker compose up -d postgres redis

# 2. Run Alembic Migrations & Start FastAPI Backend
cd backend
.\.venv\Scripts\Activate.ps1
alembic upgrade head
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Start Telegram Polling Runner (separate terminal)
cd backend
.\.venv\Scripts\Activate.ps1
python -m app.telegram.polling

# 4. Start Frontend Dev Server (separate terminal)
npm run dev -- --host 127.0.0.1 --port 5173
```

---

## D. API Contract Summary (`/api/v1/*`)

- **Auth:** `POST /auth/register`, `POST /auth/login`, `POST /auth/demo-login` (dev only), `POST /auth/refresh`, `POST /auth/logout`, `GET /me`.
- **Devices & Telemetry:** `POST /devices/pair`, `GET /devices`, `GET /devices/{id}`, `POST /devices/{id}/events` (accepts `SENSOR_TELEMETRY`, `ENVIRONMENT_STATE`, `DEVICE_STATUS`, `BUTTON_EVENT`; **rejects `SOS_EVENT` with HTTP 400**).
- **Caregivers & Telegram:** `POST /caregivers/invitations`, `GET /caregivers/invitations/pending`, `POST /caregivers/invitations/{id}/accept`, `POST /caregivers/invitations/{id}/revoke`, `GET /caregivers`, `POST /caregivers/{id}/revoke`, `POST /telegram/link`, `GET /telegram/status`, `POST /telegram/unlink/{id}`, `POST /telegram/webhook`.
- **SOS & Locations:** `POST /sos`, `GET /sos/active`, `GET /sos/history`, `GET /sos/{id}`, `POST /sos/{id}/locations`, `GET /sos/{id}/locations`, `POST /sos/{id}/stop`, `GET /deliveries`, `GET /sos/{id}/deliveries`, `GET /dashboard/summary`, `GET /audit`, `GET /health`.

---

## E. SOS State Machine, GPS & 10-Minute Tracking

- **Separation of Lifecycles:** Stopping location sharing (`POST /api/v1/sos/{id}/stop`) transitions `sharing_status` to `STOPPED`, sets `next_update_at = null`, and atomically cancels `PENDING`/`RUNNING` `ScheduledJobRecord` rows. **`emergency_status` remains `ACTIVE` / auditable** and is never falsely resolved by stop-sharing.
- **Browser Geolocation Engine (`locationEngine.js`):** Uses `navigator.geolocation.watchPosition()` with `enableHighAccuracy: true, maximumAge: 0` over a bounded window, picking the best reading by horizontal `coords.accuracy` and freshness (`HIGH`, `GOOD`, `APPROXIMATE`, `LOW`, or `UNAVAILABLE`). Never fabricates accuracy or Bengaluru coordinates.
- **Platform Limitation:** Browser-based PWAs cannot guarantee background GPS capture when the tab or screen is suspended. Continuous background 10-minute GPS requires a native Android/iOS foreground service.

---

## F. Virtual Device Lab Demo Guide

1. Open `http://127.0.0.1:5173` and click **Shared Team Demo (Cane User)** (`demo.user@navicane.test`).
2. Open **Contacts** $\to$ verify `Demo Caregiver` $\to$ click **Link Telegram** $\to$ open `@NavicaneCareBot` and press **Start** $\to$ click **Refresh status** (`TELEGRAM LINKED`).
3. Open **Virtual Lab** (`#/virtual-device-lab`) $\to$ enter manual coordinates or click **USE MY CURRENT LOCATION** (Browser Geolocation Injection) $\to$ verify MapLibre preview.
4. Click **Trigger SOS (Simulated)** $\to$ verify `BACKEND PERSISTED` and Telegram delivery status.
5. Inspect **Active SOS Console** (`#/sos/live`) and **Location History** (`#/locations`) $\to$ test **Send 10m GPS Update** and **Stop Sharing**.

*(Note: Virtual Device Lab validates software workflows using simulated device events. It does not prove physical ESP32, sensor, electrical, BLE radio or real-world emergency performance.)*

---

## G. Test Commands & Results

- **Firmware Native C++14 (`g++ -std=c++14 -DUNIT_TEST`):** `16/16 PASS` (`test_phase2a`, `test_phase2b`, `test_phase2c`, `test_phase3`, `test_phase4`).
- **Backend Pytest (`python -m pytest`):** `31 passed, 1 skipped` (`test_postgres_integration.py` skipped without `POSTGRES_TEST_URL`).
- **Frontend Node Unit Suites (`node --test tests/unit/*.mjs`):** `6/6 PASS` (`location-engine`, `phase6-backend`, `virtual-lab`).
- **Frontend Production Build (`npm run build`):** `PASS` (`1619` modules compiled, `0` errors).
- **Playwright E2E Suites:** Verified across `verify-navigation.mjs`, `test-caregiver-onboarding.mjs`, `test-maplibre-integration.mjs`, `test-real-location-and-sos-ui.mjs`, and `test-master-software-integration.mjs`.
- **Blocked / Not Runnable:**
  - `pio run -e esp32dev` (PlatformIO CLI not installed; physical hardware unverified).
  - Android Gradle build (`gradlew.bat` absent in `mobile/android/`) & iOS Xcode build (requires macOS).
  - Live Telegram BotFather delivery requires interactive caregiver `/start` on a personal Telegram account.

---

## H. Software Team Acceptance Checklist

- [x] Shared backend-authenticated demo login & multi-caregiver Telegram linking implemented.
- [x] Real browser geolocation engine (`locationEngine.js`) & 5-stage SOS UI (`Alert.jsx`) implemented.
- [x] MapLibre GL JS + OpenFreeMap integrated into Active SOS, Location History, and Virtual Device Lab.
- [x] BLE GATT v1 (`FE60`–`FE65`) UTF-8 JSON contract consistent across firmware, Android, iOS, web, and backend.
- [x] Zero paid services or secrets committed; `hardwareVerified` remains `false`.
- [ ] Physical ESP32, Android APK, iOS IPA, and live caregiver Telegram bench verification (handed over to Hardware & Joint QA).
