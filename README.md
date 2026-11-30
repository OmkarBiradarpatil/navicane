# NAVICANE

**Assistive Smart-Cane & Connected Emergency Response Platform**

NAVICANE combines local, offline-first environmental obstacle/wall awareness on an **ESP32 smart cane** with a **connected emergency-assistance pipeline** spanning Bluetooth Low Energy (BLE), Android/iOS companion apps, an authoritative backend, a Telegram caregiver workflow, and a web dashboard.

> **Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`

---

## Table of Contents

1. [Two Operating Pillars](#two-operating-pillars)
2. [Product Boundaries](#product-boundaries)
3. [System Architecture](#system-architecture)
4. [Implementation Phases & Team Ownership](#implementation-phases--team-ownership)
5. [Current Verified Baseline](#current-verified-baseline)
6. [Repository Structure](#repository-structure)
7. [Local Installation & Commands](#local-installation--commands)
8. [Environment Configuration](#environment-configuration)
9. [Security & Privacy Principles](#security--privacy-principles)
10. [Deployment](#deployment)
11. [License & Third-Party Attribution](#license--third-party-attribution)

---

## Two Operating Pillars

### Pillar A — Local Smart-Cane Assistance (ESP32)
Time-critical obstacle detection, wall-awareness tracking, and local buzzer/vibration/LED feedback run **directly on the ESP32** and must operate independently of:
- A paired phone being connected
- Internet connectivity
- Backend, database, or Telegram availability

### Pillar B — Emergency & Connected Assistance
Physical SOS and assistant buttons communicate over BLE to a paired mobile app, which forwards authenticated events to the authoritative NAVICANE backend:
- Persisted SOS session lifecycle (`IDLE → STARTING → ACTIVE → ACTIVE_WITH_DEGRADED_LOCATION → STOPPING → STOPPED`)
- Phone-based GPS location capture (unless a verified stick GPS source is added)
- Initial Telegram emergency alerts to authorized caregivers (even if location is unavailable)
- Periodic location updates at the agreed **10-minute cadence** while sharing remains active
- Authorized, atomic **Stop location sharing** control (distinct from resolving the emergency)
- Voice-command/assistant fallback, walking navigation handoff, and calling handoff

---

## Product Boundaries

NAVICANE is an assistive prototype—not a substitute for a trained mobility aid, orientation-and-mobility instruction, a guide dog, emergency services, or a certified medical/safety device. It does not guarantee collision avoidance, pedestrian identification, or emergency response.

---

## System Architecture

```text
                    NAVICANE PHYSICAL STICK (ESP32)
  +--------------------------------------------------------+
  | Sensors (models/mounting frozen in Phase 1)            |
  | SOS button | Assistant button | Battery/status          |
  | Buzzer | Vibration motor(s) | LED (if fitted)           |
  |  - Local obstacle/wall decision loop (offline-safe)    |
  |  - BLE GATT service / event IDs / acknowledgements       |
  +---------------------------+----------------------------+
                              |
                         Bluetooth LE
                              |
                  +-----------+-----------+
                  |                       |
             Android app              iOS app
                  |                       |
                  +-----------+-----------+
                              |
                         HTTPS APIs
                              |
                     NAVICANE BACKEND
             +--------------------------------+
             | Auth, users, devices, pairing  |
             | Persisted SOS state machine    |
             | Location & audit records       |
             | Durable 10-min job scheduler   |
             | Caregiver auth & Telegram bot  |
             +-----------+--------------------+
                         |             |
                    PostgreSQL     Telegram Bot API
                         |             |
                    Web App       Authorized Caregiver
```

### Component Authority

| Component | Authoritative Responsibility | Must Not Own |
|---|---|---|
| **ESP32 Firmware** | Sensor sampling, filtering, local obstacle/wall logic, local alerts, button events, BLE GATT | Telegram tokens, cloud credentials, caregiver DB, phone GPS |
| **Android / iOS Apps** | BLE central / CoreBluetooth, OS permissions, phone location, backend API calls, OS handoffs | Primary real-time obstacle decision loop |
| **Backend** | Users, device ownership, caregiver authorization, SOS lifecycle, location records, durable scheduling, audit & delivery state | Claiming phone GPS without the phone |
| **Telegram Bot** | Authorized caregiver notifications & inline Stop action | Source of truth for session state or authorization |
| **Web App** | User/caregiver administration and monitoring visibility | Authoritative security enforcement |

---

## Implementation Phases & Team Ownership

### Developer A — Hardware, Firmware & Mobile (Phases 1–5)
1. **Phase 1:** Repository audit, hardware discovery, pin/sensor/BLE contract freeze
   - [Hardware Inventory & Pin Contract](docs/HARDWARE_INVENTORY.md)
   - [Sensor Integration Contract](docs/SENSOR_INTEGRATION_CONTRACT.md)
   - [Product Requirements & Traceability Matrix](docs/PRODUCT_REQUIREMENTS.md)
   - [Obstacle Detection Specification](docs/OBSTACLE_DETECTION_SPECIFICATION.md)
   - [Wall Awareness & Transition Logic](docs/WALL_AWARENESS_LOGIC.md)
   - [Alert & Vibration Protocol](docs/ALERT_AND_VIBRATION_PROTOCOL.md)
   - [BLE Protocol Specification](docs/BLE_PROTOCOL.md)
   - [Backend API Contract](docs/API_CONTRACT.md)
   - [SOS State Machine & Cadence](docs/SOS_STATE_MACHINE.md)
   - [Mobile Capability Matrix](docs/ANDROID_IOS_CAPABILITY_MATRIX.md)
   - [Security & Privacy Specification](docs/SECURITY_AND_PRIVACY.md)
   - [Comprehensive Test Strategy](docs/TEST_STRATEGY.md)
   - [Real-World Scenario Tests](docs/REAL_WORLD_SCENARIO_TESTS.md)
   - [Phase Status Dashboard](docs/PHASE_STATUS.md)
2. **Phase 2:** ESP32 sensor acquisition and hardware abstraction layer
3. **Phase 3:** Obstacle detection, wall awareness, and local decision engine
4. **Phase 4:** Local alert arbitration, physical feedback, and button handling
5. **Phase 5:** BLE GATT integration and Android (Kotlin) / iOS (CoreBluetooth) companion apps

### Developer B — Backend, Telegram, Web & Release (Phases 6–10)
6. **Phase 6:** Authoritative backend, database migrations, `/api/v1/*` + OpenAPI, persisted SOS state machine, idempotent event ingestion, and durable 10-minute scheduler
7. **Phase 7:** Telegram caregiver linking (single-use codes), SOS/location notifications, authorized stop control, and authenticated web dashboard
8. **Phase 8:** Security, privacy, IDOR/authorization tests, rate limiting, failure-mode recovery, and backup/restore verification
9. **Phase 9 (Joint):** Full physical and end-to-end validation on assembled cane, Android/iOS devices, real database, and test Telegram bot
10. **Phase 10:** Production deployment, monitoring, smoke tests, user/caregiver documentation, and handover

---

## Current Verified Baseline

What is currently **Verified** in this repository (`main`):
- **Web Frontend (`src/`):** React 18 + Vite 5 mobile-first PWA (`450px` centered frame on desktop) with completed **NAVICANE** hero & auth UI (`Welcome`, `Register`, `ForgotPassword`), `CaregiverDashboard`, `Home`, `Countdown`, `Alert`, `Contacts`, `Trigger` (Web Bluetooth & WebSocket scaffolding), `History`, and `Settings`.
- **Prototype Relay (`relay/server.mjs`):** Dependency-free Node.js `>=18` server providing `/health`, `/trigger`, `/subscribe` (WebSocket), `/alert` (Resend email), and `/auth/*` (`scryptSync` + HMAC-SHA256).

> **Note:** Authoritative PostgreSQL persistence, `/api/v1/*` OpenAPI endpoints, durable 10-minute scheduling, Telegram Bot integration, ESP32 firmware, and native Android/iOS apps are gated by Phases 1–10 and tracked in `docs/PHASE_STATUS.md` on `feature/phases-6-10`.

---

## Repository Structure

```text
Navicane/
├── .github/workflows/       # GitHub Pages CI/CD workflow
├── docs/
│   ├── architecture/        # Frontend, routing, state & SOS lifecycle docs
│   ├── deployment/          # Relay audit & deployment guides
│   ├── development/         # Environment, testing checklist & roadmap
│   ├── hardware/            # ESP32 Wi-Fi & BLE protocol notes
│   ├── integration/         # Hardware integration overview
│   ├── security/            # Security posture & relay hardening
│   └── THIRD_PARTY_NOTICES.md
├── public/
│   ├── brand/               # Navicane logo, hero artwork & SVG mark
│   ├── icons/               # PWA & favicon PNG assets
│   ├── manifest.webmanifest # PWA metadata
│   └── sw.js                # Service worker (navicane-v1)
├── relay/
│   ├── .env.example         # Safe environment variable template
│   ├── package.json         # Relay manifest (navicane-relay)
│   ├── README.md            # Relay quickstart
│   └── server.mjs           # Reference HTTP, WebSocket & auth relay
├── scripts/                 # Standalone bundler & screenshot automation
├── src/
│   ├── app/                 # App.jsx & hash router
│   ├── components/ui/       # Shared UI primitives
│   ├── devices/             # Web BLE, WebSocket & deviceManager bus
│   ├── features/            # sos, auth, caregiver, contacts, history, settings
│   ├── services/            # authService.js & alertService.js
│   ├── store/               # React Context + localStorage persistence
│   ├── styles/              # Global CSS & mobile-frame styles
│   └── main.jsx             # Entry point & SW registration
├── tests/integration/       # Automated relay verification
├── .env.example             # Environment variable template
├── index.html               # App HTML shell
├── LICENSE                  # MIT License
├── package.json             # Frontend manifest & scripts
├── render.yaml              # Render Blueprint for relay deployment
└── vite.config.js           # Vite configuration
```

---

## Local Installation & Commands

### Prerequisites
- **Node.js:** `>= 18` (verified on `v24.13.0`)
- **npm:** `>= 9` (verified on `11.6.2`)
- **Git:** `>= 2.30`

### Setup
```bash
git clone https://github.com/OmkarBiradarpatil/navicane.git
cd navicane
npm ci
```

### Commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite development server at `http://localhost:5173` |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally on port `4173` |
| `npm run test:relay` | Run automated relay health, auth (`401`), and WebSocket trigger tests |
| `node relay/server.mjs` | Start the local HTTP, WebSocket & auth relay on port `8787` |

**Safe Demo Mode URL:** `http://localhost:5173/?demo=1#/home`

---

## Environment Configuration

Never commit `.env` files, API keys, or bot tokens. Copy `.env.example` to `relay/.env` for local relay configuration:

```bash
cp .env.example relay/.env
```

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8787` | Relay HTTP/WebSocket listening port |
| `TOKEN` | `changeme` | Shared secret for prototype `/trigger`, `/alert`, `/subscribe` |
| `RESEND_API_KEY` | `""` | Optional Resend API key for emergency email delivery |
| `MAIL_FROM` | `Navicane <onboarding@resend.dev>` | Verified sender address in Resend |
| `VITE_RELAY_URL` | `http://localhost:8787` | Frontend auth/relay base URL |
| `VITE_SUPABASE_URL` | `""` | Optional Supabase project URL for GoTrue / Google OAuth |
| `VITE_SUPABASE_ANON_KEY` | `""` | Optional Supabase anon key |

---

## Security & Privacy Principles

- **Backend as Source of Truth:** Users, device ownership, caregiver authorization, SOS state, and audit logs must be enforced server-side.
- **No Secrets in Client Bundles or Firmware:** Telegram bot tokens, database credentials, and Resend keys remain strictly server-side.
- **Location Integrity:** Stale or unavailable GPS coordinates must never be presented as live. Stopping location sharing is atomic, authorized, and idempotent.
- See [docs/security/SECURITY.md](docs/security/SECURITY.md) for current relay hardening notes.

---

## Deployment

- **Frontend (GitHub Pages):** [.github/workflows/deploy.yml](.github/workflows/deploy.yml) builds `dist/` on push to `main`.
- **Relay (Render):** [render.yaml](render.yaml) deploys `relay/` with an auto-generated `TOKEN` behind TLS (`https://` / `wss://`).

---

## License & Third-Party Attribution

NAVICANE is distributed under the [MIT License](LICENSE).  
Third-party notices and upstream attribution are documented in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
