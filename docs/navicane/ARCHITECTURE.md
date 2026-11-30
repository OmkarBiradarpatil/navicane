# Navicane Baseline — OpenSOS Source Architecture Audit

## 1. Frontend Architecture
- **Stack:** React 18 (`react`, `react-dom`), `lucide-react` icons, Vite 5 (`base: './'` for relative asset paths).
- **Entry Point:** `src/main.jsx` mounts `<StoreProvider><App /></StoreProvider>` into `#root` and registers `./sw.js` when served over `http`/`https`.
- **Screens:** `src/screens/` contains `Welcome`, `Onboarding`, `Home`, `Countdown`, `Alert`, `Contacts`, `ContactForm`, `Trigger`, `Bluetooth`, `Webhook`, `History`, and `Settings`.

## 2. Application Routing (`src/router.jsx`)
- Minimal hash-based router (`window.location.hash`), defaulting to `/welcome`.
- Supports query parameters in the hash (e.g. `#/alert?mode=test` or `#/alert?view=success`).
- `App.jsx` redirects un-onboarded users to `/welcome` unless `path` is `/welcome` or `/onboarding`, or `?demo=1` is present in `window.location.search`.

## 3. State Management (`src/store.jsx`)
- React Context (`StoreProvider` / `useStore`) persisted to `localStorage` under key `opensos.state.v1`.
- Persists `onboarded`, `contacts`, `trigger` (`'hold' | 'bluetooth' | 'webhook'`), `bluetooth`, `webhook`, `settings`, and `history`.
- `readiness(state)` gates the Home SOS button on: `contacts.length > 0`, `location.enabled`, `network.online`, and a configured/verified `trigger`.
- `?demo=1` invokes `seedDemo()` once on mount (`window.__demoSeeded`).

## 4. SOS Alert Lifecycle
1. **Trigger:** User holds the Home SOS button for `HOLD_MS = 1200` ms (`src/screens/Home.jsx`), or a connected BLE/Wi-Fi device calls `fireTrigger()` (`src/devices/manager.js`), which triggers `navigate('/countdown')` in `src/App.jsx`.
2. **Countdown (`src/screens/Countdown.jsx`):** Counts down `state.settings.countdownSeconds` (default `10` s). User can tap **Send now** or **Cancel** (`back()`).
3. **Delivery (`src/screens/Alert.jsx` + `src/mock/service.js`):** Calls `sendAlert()`, acquires location, sends `POST /alert` to relay if configured and contacts have emails (otherwise simulates delivery), updates per-contact status, and records an entry in `state.history`.

## 5. Location Acquisition (`src/mock/service.js`)
- Uses `navigator.geolocation.getCurrentPosition` (`enableHighAccuracy: true`, `timeout: 9000`, `maximumAge: 15000`).
- Returns `{ lat, lng, accuracy, label, mapsUrl, real: true }`.
- Falls back to `getMockLocation()` (`37.7749, -122.4194`, `real: false`) if geolocation is unavailable or denied.

## 6. Emergency Contact Management
- Stored in `state.contacts` (`{ id, name, phone, email, relation }`).
- Managed via `Contacts.jsx` and `ContactForm.jsx` using `addContact` and `removeContact`.

## 7. BLE & Wi-Fi Trigger Communication (`src/devices/`)
- `manager.js`: Global event bus (`onDeviceTrigger`, `fireTrigger`) and active connection registry (`registerConnection`, `unregisterConnection`).
- `ble.js`: Web Bluetooth (`navigator.bluetooth.requestDevice`) with optional `namePrefix`, `service`, and `characteristic` UUIDs; subscribes to `characteristicvaluechanged` notifications.
- `wifi.js`: Connects to `ws://` or `wss://` relay via `WebSocket` (6000 ms timeout) and fires trigger on JSON `{ type: 'sos' }` or `{ event: 'trigger' }`.

## 8. Backend Relay & Email (`relay/server.mjs`)
- Dependency-free Node HTTP + raw RFC 6455 WebSocket server.
- `POST /trigger?token=...` broadcasts `{ type: 'sos', deviceId, at, id }` to all `/subscribe` WebSocket clients.
- `POST /alert?token=...` sends emails via Resend (`https://api.resend.com/emails`) if `RESEND_API_KEY` is set.

## 9. Offline / PWA (`public/sw.js`, `public/manifest.webmanifest`)
- Network-first fetch handler with `opensos-v1` cache fallback (`./index.html`) for GET requests.

## 10. Demo Mode vs. Real Functionality
- **Real:** GPS Geolocation, Web Bluetooth pairing/notifications, WebSocket relay subscription, `POST /trigger` relay broadcast, Resend email delivery when `RESEND_API_KEY` and `wss://`/`ws://` relay are configured.
- **Simulated / Mock:** Demo button pairing (`pairDemo()`), `https://` plain webhook verification in `Webhook.jsx` (1300 ms timeout), mock location fallback when GPS is denied, and simulated contact delivery when no relay/email is configured.
