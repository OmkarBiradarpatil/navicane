# Navicane Local & Integration Testing Checklist

- [x] **Application startup:** `npm run dev` serves `http://localhost:5173` with 0 console/page errors.
- [x] **Onboarding:** `#/welcome` renders and **Get started** navigates to `#/onboarding`.
- [x] **Demo mode & SOS UI:** `?demo=1#/home` renders **SOS**, **System ready**, and demo contacts/history.
- [x] **Production build:** `npm run build` succeeds cleanly.
- [x] **Relay health & auth:** `GET /health` returns `200`; `POST /trigger` with invalid token returns `401`.
- [x] **Wi-Fi trigger & WebSocket:** `POST /trigger` with valid token broadcasts `{ type: 'sos' }` to `/subscribe` WebSocket client.
- [ ] **GPS permissions & real location:** Verify `navigator.geolocation` prompt and coordinates in browser (`Alert.jsx`).
- [ ] **SOS countdown & cancellation:** Hold SOS button (`1.2s`), verify countdown, test **Cancel** and **Send now**.
- [ ] **Contact management:** Add and remove contacts in `#/contacts` and `#/contacts/new`.
- [ ] **BLE pairing (Hardware):** Test Web Bluetooth scan and GATT `NOTIFY` with physical ESP32 firmware in Chrome/Edge.
- [ ] **Network disconnection & recovery:** Verify WebSocket reconnect behavior and offline PWA shell (`sw.js`).
- [ ] **Duplicate SOS events:** Verify debounce/cooldown when multiple triggers arrive during countdown/alert.
