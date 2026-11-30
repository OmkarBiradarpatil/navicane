# Navicane Development Readiness & Roadmap

## A. Feature Inventory & Reuse Classification
- **Reuse Unchanged:** Hash router (`router.jsx`), `localStorage` store (`store.jsx`), `Home` hold-to-SOS UI, `Countdown` ring, `Alert` progress/result UI, `Contacts` CRUD, `History`, `Settings`, PWA `sw.js`.
- **Adapt for Navicane:**
  - `src/devices/ble.js` & `Bluetooth.jsx`: Add default Navicane GATT Service/Characteristic UUIDs and auto-reconnect on `gattserverdisconnected`.
  - `src/devices/wifi.js`: Add exponential backoff WebSocket reconnection and heartbeat/ping.
  - `relay/server.mjs`: Add rate limiting, trigger deduplication window, and optional device-scoped tokens.
  - Branding: Update `manifest.webmanifest`, `index.html`, and UI copy from OpenSOS to Navicane while preserving `LICENSE` and attribution.

## B. Milestones
1. **M1 — Baseline (Complete):** Independent Navicane Git repo, verified local dev/build, relay verified, landing hero + auth UI verified on `main`.
2. **M2 — Phases 6–10 Governance & Audit (Complete on `feature/phases-6-10`):** Repository audited against `NAVICANE_Unified_Implementation_Plan_v1.1.md` (`docs/PHASES_6_10_REPOSITORY_AUDIT.md`, `docs/PHASE_STATUS.md`).
3. **M3 — Phase 6 (Backend, DB & SOS Orchestration):** PostgreSQL schema + migrations, `/api/v1/*` + OpenAPI, persisted SOS state machine, event idempotency, durable 10-minute scheduler/worker, audit logs.
4. **M4 — Phase 7 (Telegram Caregiver Workflow & Web Dashboard):** Single-use Telegram linking codes, bot notifications, authorized inline stop-location-sharing, authenticated dashboard backed by canonical APIs.
5. **M5 — Phase 8 (Security, Privacy & Failure Recovery):** Threat model, IDOR/auth tests, rate limiting, stop/update race & worker restart verification, backup/restore.
6. **M6 — Phases 9–10 (Joint E2E Validation & Release):** Physical ESP32 + Android/iOS + backend + Telegram validation, deployment runbook, and handover.
