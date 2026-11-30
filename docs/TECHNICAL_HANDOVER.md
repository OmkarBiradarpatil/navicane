# NAVICANE — Complete Technical Handover Document

**Project:** NAVICANE Smart Assistive Stick & Connected Emergency Platform  
**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**Document Version:** 1.0.0 (Release Handover)  
**Software Budget:** **₹0 (Strict Zero-Cost Open Source Infrastructure)**  
**Security Classification:** Public / Open Source Maintainer Manual (Zero Embedded Secrets)  

---

## 1. Product Overview
NAVICANE is an integrated connected mobility platform designed to empower visually impaired individuals with spatial awareness and emergency assistance. It combines an ESP32-powered physical cane (with 4-channel ultrasonic ranging, pan-servo scanning, and haptic/audio feedback), native Android and iOS mobile companion apps, an asynchronous FastAPI cloud backend, a Telegram caregiver notification bot, and a real-time web monitoring console.

---

## 2. System Architecture
The system follows a 4-tier distributed topology:
1. **Physical Cane (ESP32):** Runs autonomous obstacle detection and feedback locally in C++14 without external dependencies.
2. **Mobile Companion Bridge (Android/iOS):** Pairs over BLE, tracks GPS location, provides durable offline queueing, and bridges telemetry to the cloud.
3. **Cloud Backend (FastAPI / PostgreSQL / Redis / Celery):** Ingests events, authenticates users via JWT/scrypt, orchestrates SOS workflows, and schedules deliveries.
4. **Caregiver Endpoints (Telegram / Web):** Dispatches alerts, interactive OpenStreetMap links, and emergency controls to designated guardians.

---

## 3. Repository Structure
```text
NAVICANE/
├── backend/            # FastAPI, PostgreSQL, Redis, Celery, Pytest suite
│   ├── alembic/        # Alembic schema migrations 0001 - 0004
│   ├── app/            # REST API router, DB models, Telegram, Celery tasks
│   └── tests/          # Comprehensive Pytest test cases
├── firmware/           # PlatformIO ESP32 C++14 firmware
│   ├── include/        # Modular headers (HAL, sensors, BLE, alerts)
│   ├── src/            # Firmware entrypoint
│   └── test/           # Native C++ unit tests (Phase 2A - 4)
├── mobile/             # Native mobile companion applications
│   ├── android/        # Kotlin Jetpack Compose app with durable queue
│   └── ios/            # Swift CoreBluetooth app with URLSession & queue
├── src/                # React 18 / Vite Web Monitoring Dashboard
├── docs/               # Authoritative system documentation
├── scripts/            # Database backup, restore, and operational tools
└── docker-compose.yml  # Local multi-container deployment stack
```

---

## 4. Developer Ownership Matrix
- **Developer A (Phases 1–5):** Embedded firmware, HC-SR04 ultrasonic drivers, servo actuation, median filtering, BLE GATT server, web perception components, and base mobile companion apps.
- **Developer B (Phases 6–8):** FastAPI REST backend, PostgreSQL schemas, Alembic migrations, Redis caching, Celery worker orchestration, Telegram caregiver bot, security hardening, and rate limiting.
- **Joint Integration Lead (Phases 9–10):** Cross-subsystem integration, BLE wire protocol freezing, mobile HTTP networking, durable offline queueing, E2E validation, and release qualification.

---

## 5. Firmware Setup & Toolchain
- **Framework:** Arduino-ESP32 on PlatformIO Core 6.1+.
- **Language Standard:** C++14.
- **Configuration Header:** `firmware/include/navicane/config/hardware_profile.h`.
- **Target Microcontroller:** ESP32-WROOM-32D (38-pin DevKit).
- **Compilation Command:** `pio run -e esp32dev` in `firmware/`.
- **Unit Test Runner:** MinGW `g++ -std=c++14 -I firmware/include firmware/test/test_*.cpp`.

---

## 6. Hardware Inventory & Reconciliation
- **Ultrasonic Sensors:** 4x HC-SR04 ($5\,\text{V}$).
- **Scanning Servo:** 1x TowerPro SG90 Micro-Servo.
- **Feedback:** 1x Piezo Active Buzzer, 1x 1027 Coin Vibration Motor, 1x RGB LED.
- **Power:** 18650 Li-ion cell ($3.7\,\text{V}$, $2600\,\text{mAh}$) + TP4056 USB-C Boost ($5\,\text{V}$).
- **Open Reconciliation:** Reconcile pin differences between `HARDWARE_INVENTORY.md` and `hardware_profile.h` before flashing physical hardware.

---

## 7. BLE Wire Contract (Frozen Protocol v1)
- **Primary Service UUID:** `0000FE60-6E61-7669-6361-6E6500000000`
- **Telemetry Characteristic (`FE61`):** UTF-8 JSON emitting 4-channel distances (`F`, `L`, `R`, `D`), quality codes (`OK`, `OOR`, `TO`, `FLT`), and health codes (`OK`, `DEG`).
- **SOS Characteristic (`FE64`):** Dedicated emergency trigger frame; rejected on telemetry endpoints.
- **Payload Bound:** Negotiated ATT MTU 247 bytes, max JSON buffer 256 bytes.

---

## 8. Android Companion Application Setup
- **Source Path:** `mobile/android/`.
- **Language & UI:** Kotlin 1.9+, Jetpack Compose, Material 3.
- **Target SDK:** Android 14 (API 34); Minimum SDK: Android 8.0 (API 26).
- **Networking:** Zero-dependency `HttpURLConnection` (`NavicaneApiClient.kt`).
- **Offline Persistence:** `sos_offline_queue.json` in sandboxed internal storage.
- **Build Command:** `./gradlew assembleDebug` or `./gradlew testDebugUnitTest`.

---

## 9. iOS Companion Application Setup
- **Source Path:** `mobile/ios/`.
- **Language & Framework:** Swift 5.9+, SwiftUI, CoreBluetooth, CoreLocation.
- **Target Platform:** iOS 16.0+.
- **Networking:** Zero-dependency `URLSession` async/await (`NavicaneApiClient.swift`).
- **Offline Persistence:** `navicane_ios_sos_queue.json` managed by `SosOfflineQueueManager.swift`.
- **Build Tool:** Xcode 15+ or Swift Package Manager (`swift build`).

---

## 10. Backend Engine & API Architecture
- **Framework:** FastAPI 0.110+ on Python 3.12+.
- **Endpoints:** 26 REST API routes across Auth, Devices, Caregivers, SOS, Telegram, and Dashboard.
- **Security:** Scrypt password hashing, JWT bearer tokens, atomic refresh-token rotation, IDOR checks, and sliding-window rate limiters.
- **Startup:** `uvicorn app.main:app --host 0.0.0.0 --port 8000`.

---

## 11. Database Schema & Alembic Migrations
- **Engine:** PostgreSQL 16 (or local SQLite for dev/test).
- **Migration Path:** `backend/alembic/versions/`:
  - `0001_initial_core_schema`: Users, Devices, Caregivers, AuditEvents.
  - `0002_refresh_tokens_and_security`: Token families, revocation, failed attempts.
  - `0003_sos_and_resilient_jobs`: SOS sessions, location records, scheduled tasks.
  - `0004_telegram_link`: Telegram user mappings, delivery logs.
- **Migration Command:** `alembic upgrade head`.

---

## 12. API Contract & Endpoint Overview
- `POST /api/v1/auth/register` & `/login` & `/refresh` & `/logout`
- `POST /api/v1/devices/pair` & `GET /api/v1/devices`
- `POST /api/v1/devices/{id}/events`: Ingests sensor observations with strict schema checks and LRU deduplication.
- `POST /api/v1/sos`: Creates emergency session with idempotency key.
- `POST /api/v1/sos/{id}/locations`: Ingests GPS breadcrumbs (409 Conflict if sharing stopped).
- `POST /api/v1/sos/{id}/stop`: Idempotently stops sharing and cancels scheduled tasks without resolving emergency.
- `GET /api/v1/dashboard/summary`: High-level aggregated statistics for users and caregivers.

---

## 13. Telegram Caregiver Bot Configuration
- **Bot Engine:** `app.telegram.dispatcher` and `app.telegram.handlers`.
- **Configuration Variables:** `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`.
- **Linking Flow:** Caregiver generates 6-digit code on portal; inputs `/link <code>` in Telegram.
- **Interactive Action:** Inline keyboard button `[Stop Location Sharing]` validates caregiver authorization in SQL before halting updates.

---

## 14. Web Dashboard & Monitoring App
- **Source Path:** `src/` (root).
- **Framework:** React 18, Vite 5, Tailwind CSS.
- **Features:** Real-time 4-quadrant distance visualizer, environmental radar map, alert banner, and caregiver management portal.
- **Build Command:** `npm run build` (outputs to `dist/`).

---

## 15. Environment Variables Configuration
Refer to `backend/.env.example`:
```env
APP_ENV=production
SECRET_KEY=generate-a-strong-random-secret-key-at-least-32-chars
DATABASE_URL=postgresql+psycopg://navicane:navicane@postgres:5432/navicane
REDIS_URL=redis://redis:6379/0
TELEGRAM_ENABLED=true
TELEGRAM_BOT_TOKEN=your_telegram_bot_token_from_botfather
TELEGRAM_BOT_USERNAME=NavicaneCaregiverBot
```

---

## 16. Build Commands Reference
| Subsystem | Build Command | Output Artifact |
| :--- | :--- | :--- |
| **Backend** | `pip install -r requirements.txt` | Python runtime environment |
| **Frontend** | `npm run build` | `dist/` (static HTML/JS/CSS assets) |
| **Firmware** | `pio run -e esp32dev` | `.pio/build/esp32dev/firmware.bin` |
| **Android** | `./gradlew assembleDebug` | `app/build/outputs/apk/debug/*.apk` |
| **iOS** | `swift build` | Swift package build binaries |

---

## 17. Test Commands Reference
- **Backend:** `cd backend && python -m pytest tests/ -v`
- **Firmware Native C++:** Compile and run `firmware/test/test_*.cpp` via `g++ -std=c++14`.
- **Frontend BLE:** `node tests/unit/test-ble-telemetry.mjs`
- **Android Unit:** `./gradlew testDebugUnitTest`
- **Database Backup Verification:** `python scripts/db_ops.py verify --backup-dir ./backups`

---

## 18. Deployment Architecture
- **Local / Self-Hosted Stack:** Managed via `docker-compose.yml`.
- **Services:** `postgres:16-alpine`, `redis:7-alpine`, `backend` (FastAPI), and `worker` (Celery).
- **Networking:** Internal isolated bridge network `navicane_default`; only ports 8000 (API) and 5432 (DB) mapped locally.
- **Startup:** `docker compose up -d --build`.

---

## 19. Backup and Recovery Procedures
- **Tool:** `scripts/db_ops.py`.
- **Backup Execution:** `python scripts/db_ops.py backup --db-url "<URL>" --backup-dir ./backups`.
- **Verification Execution:** `python scripts/db_ops.py verify --backup-dir ./backups`.
- **Integrity Guarantee:** Uses SHA-256 metadata verification and tests restore into an isolated scratchpad database.

---

## 20. Security & Privacy Hardening
- **Authentication:** Scrypt-hashed passwords, short-lived JWT access tokens ($15\,\text{min}$), single-use refresh token rotation with family revocation.
- **Authorization:** Strict ownership checks on devices, caregivers, and sessions; IDOR attempts logged with `AUTHZ_DENIED`.
- **Location Privacy:** Coordinate retention automatically restricted; location breadcrumbs purged after 30 days.
- **Rate Limiting:** Sliding-window limiter in Redis with in-process fallback to defend against credential stuffing.

---

## 21. Troubleshooting Guide
- **Alembic migration fails on SQLite:** Set `ALLOW_SQLITE_FOR_TESTS=true` and execute from `backend/` directory.
- **Celery worker cannot connect to Redis:** Ensure Redis container is healthy (`docker compose ps`) and `REDIS_URL` uses hostname `redis`.
- **Mobile app cannot pair with cane:** Check BLE advertising permissions; ensure no other device is bonded to `Navicane-Cane`.

---

## 22. Known System Limitations
1. **Physical Pinout Incompatibility:** Must be reconciled on the bench before flashing physical hardware.
2. **Web Bluetooth User Gesture:** Web Bluetooth API requires an explicit click to connect; automatic background reconnect is blocked by browser security sandboxes.
3. **iOS Background Central Throttling:** Background BLE telemetry updates subject to Apple iOS power management.

---

## 23. Open Defect Register Summary
- **DEF-P0-01 (Hardware):** Pinout contradiction between inventory and firmware configuration $\to$ **OPEN (Safety Gate 1 Tripped)**.
- **DEF-P0-02 (Electrical):** HC-SR04 Echo lines require $5\text{V} \to 3.3\text{V}$ voltage dividers $\to$ **OPEN (Hardware Requirement)**.
- **DEF-P0-03 (Electrical):** GPIO 34/35 button requires external $10\text{k}\Omega$ pull-up $\to$ **OPEN (Hardware Requirement)**.
- **DEF-P1-01 through P1-03:** Telemetry endpoint, mobile HTTP client, and offline queue $\to$ **CLOSED & VERIFIED**.

---

## 24. Recovery Procedure
If a host failure occurs:
1. Restore database from latest verified backup (`navicane_backup_*.sqlite` or `.sql`).
2. Run `alembic upgrade head` to align schema revisions.
3. Boot Docker Compose stack: `docker compose up -d`.
4. Celery worker automatically claims un-dispatched pending scheduled jobs from PostgreSQL.
5. Mobile apps automatically replay any offline queued events upon reconnecting.

---

## 25. Future Maintenance Guidance
1. **Phase 10 Release Finalization:** Once Developer A confirms physical wiring, flash physical ESP32 and set `hardwareVerified = true`.
2. **Production Domain & TLS:** Bind public reverse proxy (Nginx or Caddy) with Let's Encrypt certificates to host public Telegram webhooks.
3. **Continuous Integration:** Hook `cd backend && python -m pytest tests/` into GitHub Actions workflow.
