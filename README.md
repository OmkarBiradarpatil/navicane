# NAVICANE — Assistive Smart Cane & Emergency Mobility Platform

> [!IMPORTANT]
> **Download the NAVICANE Android Companion APK:**
> - **Public GitHub Release:** [NAVICANE Android `android-v1.0.0`](https://github.com/OmkarBiradarpatil/navicane/releases/tag/android-v1.0.0)
> - **Direct APK Download:** [`app-release.apk`](https://github.com/OmkarBiradarpatil/navicane/releases/download/android-v1.0.0/app-release.apk) (Android 8.0+, Foreground-Only BLE + GPS)
> - **Android App Docs:** [mobile/android-app/README.md](mobile/android-app/README.md)

**Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1`  
**Budget Policy:** ₹0.00 (100% Free & Open-Source Stack)  
**Hardware Status:** **CONDITIONAL GO — Hardware preparation can start; physical power-up and flashing remain BLOCKED pending GPIO & electrical safety sign-off.**

> Software integration and Virtual Device Lab workflows are implemented and validated to the extent documented in the test results. Physical ESP32 integration remains subject to hardware sign-off and controlled validation.

---

## 1. Problem Statement & Objectives

Visually impaired pedestrians face two coupled challenges: real-time obstacle/drop-off navigation and reliable emergency alerting when stranded or in danger. Commercial smart canes are expensive and often rely on paid cloud SMS/maps subscriptions.

NAVICANE solves both at **₹0 software cost** by combining:
1. **Autonomous Edge Intelligence (ESP32):** Local ultrasonic obstacle/drop-off detection and tactile/audio feedback that operate completely independently of internet, phone, or cloud availability.
2. **Versioned BLE GATT v1 (`FE60`–`FE65`):** Standardized UTF-8 JSON protocol connecting the cane to Android (Kotlin), iOS (Swift), and Web Bluetooth clients.
3. **Authoritative Emergency Backend (FastAPI + PostgreSQL + Redis/Celery):** Idempotent SOS session management, separate location-sharing lifecycle, multi-caregiver authorization, and 10-minute scheduled location updates.
4. **Zero-Cost Caregiver Alerting (`@NavicaneCareBot` + MapLibre + OpenFreeMap):** Individual cryptographic Telegram caregiver linking, real-time SOS alerts with OpenStreetMap links, and interactive MapLibre GL JS emergency/trail maps.
5. **Virtual Device Lab:** Hardware-independent software simulator with real browser geolocation injection (`USE MY CURRENT LOCATION`) for full end-to-end team testing without ESP32 hardware.

---

## 2. System Architecture

```mermaid
flowchart LR
    ESP32["ESP32 Smart Cane<br/>(4x Ultrasonic, Servo, SOS Button)<br/>[Physical Hardware Pending Sign-Off]"]
    VLAB["Virtual Device Lab<br/>(Simulated Telemetry & Browser GPS)"]
    MOBILE["Mobile / Web Client<br/>(Android Kotlin / iOS Swift / React PWA)"]
    API["FastAPI Backend<br/>(/api/v1/auth, /sos, /devices, /caregivers, /telegram)"]
    DB[("PostgreSQL<br/>Sessions, Locations, Audit, Deliveries")]
    REDIS[("Redis + Celery<br/>Rate Limiter & 10-Min Scheduler")]
    TG["Telegram Bot API<br/>(@NavicaneCareBot)"]
    MAP["MapLibre GL JS<br/>(OpenFreeMap + OpenStreetMap)"]

    ESP32 -->|"BLE GATT v1 (FE60-FE65) UTF-8 JSON"| MOBILE
    VLAB -->|"Simulated Events / Browser Geolocation"| API
    MOBILE -->|"Authenticated REST / JWT"| API
    API --> DB
    API --> REDIS
    REDIS -->|"10-Min Location Updates"| API
    API -->|"Per-Caregiver Dispatch"| TG
    API -->|"Persisted Coordinates"| MAP
```

---

## 3. Repository Structure

```text
navicane/
├── README.md                 # Project overview & quick start (this file)
├── HARDWARE_HANDOVER.md      # Authoritative hardware team handover & safety gates
├── SOFTWARE_HANDOVER.md      # Authoritative software team closure, API, & setup guide
├── LICENSE                   # Project license
├── backend/                  # FastAPI, SQLAlchemy, Alembic, Celery, Telegram bot
├── firmware/                 # ESP32 C++14 HAL, BLE GATT v1, native tests & .ino sketch
├── mobile/
│   ├── android/              # Kotlin BLE Central, offline SOS queue, API client
│   └── ios/                  # Swift CoreBluetooth Central & API client
├── src/                      # React 18 + Vite 5 PWA, MapLibre, Virtual Device Lab
├── tests/                    # Unit & Playwright E2E integration tests
├── scripts/                  # Database operations & maintenance scripts
└── docs/THIRD_PARTY_NOTICES.md
```

---

## 4. Key Capabilities

- **Shared Team Demo Login:** Development-only idempotent endpoint (`POST /api/v1/auth/demo-login`) issuing genuine JWT tokens for `demo.user@navicane.test` and `demo.caregiver@navicane.test` (`NavicaneDemo2026!`).
- **Multi-Caregiver & Individual Telegram Linking:** Owners can invite multiple caregivers (`POST /api/v1/caregivers/invitations`), revoke invitations/relationships, and generate single-use `@NavicaneCareBot` deep links (`https://t.me/NavicaneCareBot?start=<token>`).
- **5-Stage Live GPS SOS & 10-Minute Tracking:** Real browser geolocation acquisition (`locationEngine.js`) with horizontal accuracy classification, immediate backend SOS persistence, per-caregiver Telegram dispatch, and 10-minute location updates while sharing is active. Stopping location sharing cancels future updates **without** falsely resolving the emergency.
- **Interactive Emergency Mapping:** MapLibre GL JS + OpenFreeMap vector tiles (`liberty` style) integrated into Active SOS Console (`#/sos/live`), Location History (`#/locations`), and Virtual Device Lab (`#/virtual-device-lab`) with visible `© OpenStreetMap contributors · OpenFreeMap` attribution.

---

## 5. Quick Start (Local Windows / Linux)

1. **PostgreSQL & Redis:** Start local PostgreSQL (`navicane` DB) and Redis (`localhost:6379`) or run `docker compose up -d postgres redis`.
2. **Backend (`backend/.env`):** Copy `backend/.env.example` to `backend/.env`, set a strong `AUTH_SECRET_KEY`, `DATABASE_URL`, `REDIS_URL`, and private `@NavicaneCareBot` credentials (`TELEGRAM_ENABLED=true`, `TELEGRAM_MODE=polling`).
3. **Run Migrations & Backend:**
   ```powershell
   cd backend
   .\.venv\Scripts\Activate.ps1
   alembic upgrade head
   python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
4. **Run Telegram Polling Runner:**
   ```powershell
   cd backend
   .\.venv\Scripts\Activate.ps1
   python -m app.telegram.polling
   ```
5. **Run Frontend:**
   ```powershell
   npm install
   npm run dev -- --host 127.0.0.1 --port 5173
   ```
6. Open `http://127.0.0.1:5173`, click **Shared Team Demo (Cane User)**, and explore **Contacts**, **Home SOS**, **Virtual Lab**, **Active SOS Console**, and **Location History**.

---

## 6. Handover Documentation

- **[HARDWARE_HANDOVER.md](HARDWARE_HANDOVER.md)** — Authoritative hardware BOM, ESP32 board questions, frozen BLE GATT v1 (`FE60`–`FE65`) contract, GPIO reconciliation (`PENDING HARDWARE APPROVAL`), electrical safety gates, staged assembly, and sign-off checklist.
- **[SOFTWARE_HANDOVER.md](SOFTWARE_HANDOVER.md)** — Complete software architecture, environment variable matrix, API contract, SOS/GPS/Telegram workflows, Virtual Device Lab demo guide, full test results, release manifest, and known limitations.
- **[Third-Party Notices](docs/THIRD_PARTY_NOTICES.md)** — Open-source attribution and licensing notices.

---

## 7. NAVICANE FINAL 2.0 Android Companion (`mobile/android-app`)

- **Package ID / Version:** `com.navicane.app` (`2.0.0+2`), `minSdk 26`, `targetSdk 34`, `compileSdk 36`
- **Passwordless Device Provisioning:** First-launch setup provisions a per-device identity via `POST /api/v1/auth/device-provision` with Android Keystore-backed `FlutterSecureStorage` credentials and `POST /api/v1/devices/{id}/revoke` reset support.
- **Connect Telegram (`@NavicaneCareBot`):** One-tap pairing code generation (`POST /api/v1/telegram/link`), status verification, and real **Send Test Alert** (`POST /api/v1/telegram/test-alert`) with server-side bot token security.
- **Dual-Backend Resilience:** Supports Primary HTTPS production and Secondary local Wi-Fi laptop backends with automatic failover, encrypted offline Emergency Profile cache, and offline SOS queue.
- **Three-Language Voice (`VoiceManager`):** English (default), Hindi, and Kannada spoken guidance (`flutter_tts`) independent of written UI language, with emergency priority interruption and optional spoken Emergency Profile details during SOS.
- **Real ESP32 BLE (`FE60`–`FE65`) & Hardware Honesty:** Live telemetry freshness checks, obstacle/wall `ALERT_EVENT` voice guidance, `ACTION_VOICE_COMMAND` assistant handoff with in-app fallback, and explicit `BLOCKED` fall-detection status when no IMU (`mpu: true`) is present.
- **CI & APK Artifacts:** Built and signature-verified by [`.github/workflows/android-release.yml`](.github/workflows/android-release.yml) (`NAVICANE_FINAL_2.0.apk` + `SHA256SUMS.txt`).
