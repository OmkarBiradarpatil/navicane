# Navicane

**Emergency SOS, live location-sharing, and connected ESP32 hardware emergency response platform.**

Navicane is an installable, offline-capable Progressive Web App (PWA) paired with a lightweight, dependency-free WebSocket/HTTP relay and hardware trigger adapters (Bluetooth Low Energy & Wi-Fi). It is designed for rapid, low-friction emergency alerting from either a smartphone screen or a physical ESP32-powered assistive cane/button.

---

## Table of Contents

1. [Core Capabilities](#core-capabilities)
2. [System Architecture](#system-architecture)
3. [Technology Stack](#technology-stack)
4. [Repository Structure](#repository-structure)
5. [Local Installation](#local-installation)
6. [Development Commands](#development-commands)
7. [Environment Configuration](#environment-configuration)
8. [Backend Relay Setup](#backend-relay-setup)
9. [ESP32 Hardware Integration](#esp32-hardware-integration)
10. [Testing & Verification](#testing--verification)
11. [Deployment](#deployment)
12. [Security Considerations](#security-considerations)
13. [License & Third-Party Attribution](#license--third-party-attribution)

---

## Core Capabilities

- **One-Press & Hold SOS Trigger:** 1.2-second press-and-hold emergency button with a configurable cancellation countdown (5s, 10s, 15s, or 30s).
- **Physical Hardware Triggers:**
  - **Bluetooth Low Energy (BLE):** Web Bluetooth GATT notification listener (`src/devices/ble/ble.js`) for local ESP32 assistive hardware.
  - **Wi-Fi / Cloud Relay:** Real-time WebSocket subscription (`src/devices/wifi/wifi.js`) triggered by `POST /trigger` from remote ESP32 devices.
- **Real-Time Location Acquisition:** Acquires high-accuracy device coordinates via the browser Geolocation API (`navigator.geolocation`) and attaches Google Maps links to alerts, with graceful fallback when GPS is unavailable.
- **Emergency Contact Management & History:** Local-first storage (`localStorage` under `navicane.state.v1` with automatic migration from legacy keys) for trusted contacts and alert/test audit logs.
- **Transactional Email Alerts:** Relay-backed email dispatch via Resend (`POST /alert`) with per-contact delivery status reporting.
- **Offline-Ready PWA:** Installable web manifest (`public/manifest.webmanifest`) and network-first service worker (`public/sw.js`).
- **Safe Demo Mode:** Append `?demo=1#/home` to explore the full UI with pre-seeded demo contacts and history without sending real alerts.

---

## System Architecture

```mermaid
flowchart LR
  ESP32_BLE["ESP32 (BLE GATT Notify)"] -->|Web Bluetooth| App["Navicane PWA (React 18 + Vite)"]
  ESP32_WiFi["ESP32 (Wi-Fi POST /trigger)"] -->|HTTPS POST + Token| Relay["Navicane Relay (Node >= 18)"]
  Relay -->|WSS /subscribe| App
  App -->|HTTPS POST /alert| Relay
  Relay -->|REST API| Resend["Resend Email API"]
  App -->|Geolocation API| GPS["Device GPS"]
```

### Key Architectural Layers

- **Application Shell (`src/app/`):** Hash-based router (`router.jsx`) and root composition (`App.jsx`) that listens globally to hardware trigger events.
- **Feature Modules (`src/features/`):** Domain-isolated UI modules for `sos`, `contacts`, `history`, and `settings`.
- **Device Layer (`src/devices/`):** Hardware protocol adapters (`ble/ble.js`, `wifi/wifi.js`) decoupled from React UI via `deviceManager.js`.
- **Services & Store (`src/services/`, `src/store/`):** Alert orchestration (`alertService.js`), GPS acquisition, and persistent client state (`store.jsx`).

---

## Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| **Frontend** | React 18, Vite 5, `lucide-react` | Zero CSS frameworks; custom design tokens in `src/styles/styles.css` |
| **PWA** | Web App Manifest + Service Worker | Network-first caching (`navicane-v1`) |
| **Hardware (Local)** | Web Bluetooth API | Chromium (Desktop / Android Chrome & Edge) |
| **Hardware (Remote)** | Native WebSocket + HTTP JSON | RFC 6455 WebSocket server in `relay/server.mjs` |
| **Backend Relay** | Node.js `>=18` (zero dependencies) | Uses built-in `node:http`, `node:crypto`, and `fetch` |
| **Email Delivery** | Resend REST API | Optional; requires `RESEND_API_KEY` |

---

## Repository Structure

```text
Navicane/
├── .github/workflows/       # GitHub Pages CI/CD workflow
├── docs/
│   ├── architecture/        # Frontend, routing, state & SOS lifecycle docs
│   ├── deployment/          # Relay audit & deployment guides
│   ├── development/         # Environment, testing checklist & roadmap
│   ├── hardware/            # ESP32 Wi-Fi & BLE protocol specifications
│   ├── integration/         # Hardware integration overview
│   ├── security/            # Threat model & relay hardening notes
│   └── THIRD_PARTY_NOTICES.md
├── public/
│   ├── brand/               # Navicane SVG brand mark
│   ├── icons/               # PWA & favicon PNG assets
│   ├── manifest.webmanifest # PWA metadata
│   └── sw.js                # Service worker
├── relay/
│   ├── .env.example         # Safe environment variable template
│   ├── package.json         # Relay manifest
│   ├── README.md            # Relay quickstart
│   └── server.mjs           # Dependency-free HTTP + WebSocket relay
├── scripts/                 # Standalone bundler & screenshot automation
├── src/
│   ├── app/                 # App.jsx & hash router
│   ├── components/ui/       # Shared UI primitives (AppHeader, Brand, TabBar)
│   ├── devices/             # BLE, Wi-Fi & global deviceManager bus
│   ├── features/            # sos, contacts, history, settings
│   ├── services/            # alertService.js (GPS + relay alert dispatch)
│   ├── store/               # React Context + localStorage persistence
│   ├── styles/              # Global CSS variables & dark/light themes
│   └── main.jsx             # Entry point & SW registration
├── tests/integration/       # Automated relay & WebSocket verification
├── .env.example             # Root environment template
├── index.html               # App HTML shell
├── LICENSE                  # MIT License
├── package.json             # Frontend manifest & scripts
├── render.yaml              # Render Blueprint for relay deployment
└── vite.config.js           # Vite configuration
```

---

## Local Installation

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

---

## Development Commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite development server at `http://localhost:5173` |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally on port `4173` |
| `npm run test:relay` | Run automated relay health, auth (`401`), and WebSocket trigger tests |
| `node relay/server.mjs` | Start the local WebSocket & email relay on port `8787` |

**Demo Mode URL:** `http://localhost:5173/?demo=1#/home`

---

## Environment Configuration

Never commit `.env` files or API tokens. Copy the template to `relay/.env` for local relay configuration:

```bash
cp .env.example relay/.env
```

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8787` | Relay HTTP/WebSocket listening port |
| `TOKEN` | `changeme` | Shared secret required on `/trigger`, `/alert`, and `/subscribe` |
| `RESEND_API_KEY` | `""` | Resend API key for real emergency email delivery (optional) |
| `MAIL_FROM` | `Navicane <onboarding@resend.dev>` | Verified sender address in Resend |

---

## Backend Relay Setup

Start the relay locally:

```bash
TOKEN=your-random-secret PORT=8787 node relay/server.mjs
```

### Endpoints

- `GET /health` → Returns `{ "ok": true, "email": <boolean> }`
- `POST /trigger?token=<TOKEN>` → Broadcasts `{ "type": "sos", "deviceId": "...", "at": <ms>, "id": "<uuid>" }` to all connected WebSocket clients
- `POST /alert?token=<TOKEN>` → Dispatches emergency emails to contacts with `email` via Resend
- `WS /subscribe?token=<TOKEN>` → WebSocket stream for the Navicane web app

See [docs/deployment/RELAY_AUDIT.md](docs/deployment/RELAY_AUDIT.md) for full details.

---

## ESP32 Hardware Integration

Navicane supports two one-way (`device -> app`) ESP32 trigger pathways without modifying core alert logic:

### 1. Wi-Fi Pathway (Cross-Platform)
- **ESP32 Action:** Send `POST https://<relay-host>/trigger?token=<TOKEN>` with `Content-Type: application/json` and body `{"deviceId":"esp32-unit-1"}`.
- **App Setup:** In **Trigger → Webhook / Wi-Fi**, connect to `wss://<relay-host>/subscribe?token=<TOKEN>`.

### 2. Bluetooth Low Energy (BLE) Pathway (Offline-Capable)
- **ESP32 Action:** Act as a BLE GATT Server advertising a custom Service UUID and a `NOTIFY` Characteristic. Any notification triggers the SOS countdown.
- **App Setup:** In **Trigger → Bluetooth button → Advanced settings**, configure the `namePrefix`, `Service UUID`, and `Characteristic UUID`, then pair via Chrome/Edge.
- **Browser Limitation:** Web Bluetooth requires Chromium (Chrome/Edge on Desktop or Android) over `https://` or `localhost`; it is not supported in iOS Safari or Firefox.

See [docs/hardware/ESP32_INTEGRATION.md](docs/hardware/ESP32_INTEGRATION.md) for protocol specifications and hardware recommendations.

---

## Testing & Verification

Run automated relay integration tests (no real emails sent):

```bash
npm run test:relay
```

For full manual, browser, GPS, and hardware testing procedures, see [docs/development/TESTING_CHECKLIST.md](docs/development/TESTING_CHECKLIST.md).

---

## Deployment

- **Frontend (GitHub Pages):** Configured in [.github/workflows/deploy.yml](.github/workflows/deploy.yml) — builds `dist/` on push to `main` and deploys to GitHub Pages.
- **Backend Relay (Render):** Configured in [render.yaml](render.yaml) — deploys `relay/` as a Node web service with an auto-generated `TOKEN`. For production emergency use, deploy on an always-on instance behind TLS (`wss://` / `https://`).

---

## Security Considerations

- **Client-Side Privacy:** Contacts, alert history, and settings are stored locally in the browser (`localStorage`) with no central user database.
- **Relay Token Protection:** Always use `wss://` and `https://` in production with a high-entropy `TOKEN` (`openssl rand -hex 24`).
- **Abuse Mitigation:** Place the relay behind Cloudflare or a reverse proxy with IP rate limiting on `POST /trigger`.
- See [docs/security/SECURITY.md](docs/security/SECURITY.md) for the full security posture.

---

## License & Third-Party Attribution

Navicane is distributed under the [MIT License](LICENSE).  
Third-party attributions and upstream open-source provenance are documented in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
