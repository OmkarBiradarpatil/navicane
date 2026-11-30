# Navicane Development Readiness & Roadmap

## A. Feature Inventory & Reuse Classification
- **Reuse Unchanged:** Hash router (`router.jsx`), `localStorage` store (`store.jsx`), `Home` hold-to-SOS UI, `Countdown` ring, `Alert` progress/result UI, `Contacts` CRUD, `History`, `Settings`, PWA `sw.js`.
- **Adapt for Navicane:**
  - `src/devices/ble.js` & `Bluetooth.jsx`: Add default Navicane GATT Service/Characteristic UUIDs and auto-reconnect on `gattserverdisconnected`.
  - `src/devices/wifi.js`: Add exponential backoff WebSocket reconnection and heartbeat/ping.
  - `relay/server.mjs`: Add rate limiting, trigger deduplication window, and optional device-scoped tokens.
  - Branding: Update `manifest.webmanifest`, `index.html`, and UI copy from OpenSOS to Navicane while preserving `LICENSE` and attribution.

## B. Milestones
1. **M1 — Baseline (Current):** Independent Navicane Git repo, verified local dev/build, relay verified, ESP32 specs documented.
2. **M2 — ESP32 Firmware & Hardware Link:** Implement ESP32 BLE GATT Notify + Wi-Fi `POST /trigger` firmware; test against local relay and Chrome Web Bluetooth.
3. **M3 — Transport Resilience:** Add WebSocket auto-reconnect, BLE reconnect, and trigger deduplication.
4. **M4 — Navicane Rebrand & Deployment:** Rebrand UI/PWA manifest, configure production `wss://` relay and verified Resend domain.
