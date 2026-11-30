# ESP32 Hardware Integration Specification

## A. Wi-Fi Integration Pathway (Source-Confirmed)

From `relay/server.mjs` and `src/devices/wifi.js`:

- **Relay WebSocket URL (App):** `wss://<host>/subscribe?token=<TOKEN>` (or `ws://localhost:8787/subscribe?token=<TOKEN>` locally)
- **Device Trigger Endpoint:** `POST https://<host>/trigger?token=<TOKEN>`
- **Headers:** `Content-Type: application/json`
- **Authentication:** Shared secret `TOKEN` in query parameter `?token=<TOKEN>` (`401` if missing/invalid)
- **Device Request Payload:** `{ "deviceId": "esp32-unit-1" }` (optional; defaults to `"device"`)
- **Relay Response:** `200 OK` `{ "ok": true, "delivered": <clientCount> }`
- **WebSocket Broadcast to App:** `{ "type": "sos", "deviceId": "esp32-unit-1", "at": <epochMs>, "id": "<uuid>" }`
- **App Handling:** `src/devices/wifi.js` checks `m.type === 'sos' || m.event === 'trigger'` and calls `fireTrigger('wifi', { deviceId: m.deviceId })`.
- **Current Gaps:** `src/devices/wifi.js` has no automatic WebSocket reconnect/backoff on `close` or `error` (the UI displays `Retry attempts: 3` in `Webhook.jsx`, but `wifi.js` does not implement auto-retry).

## B. Bluetooth Low Energy (BLE) Integration Pathway (Source-Confirmed)

From `src/devices/ble.js` and `src/screens/Bluetooth.jsx`:

- **Browser API:** Web Bluetooth (`navigator.bluetooth.requestDevice`)
- **Service / Characteristic UUIDs:** Not hardcoded; user-configurable in `Bluetooth.jsx` (`bt.namePrefix`, `bt.serviceUuid`, `bt.characteristicUuid`).
- **Required GATT Property:** `NOTIFY` on the configured characteristic (`startNotifications()` + `characteristicvaluechanged` listener).
- **Payload:** Any notification payload triggers `fireTrigger('bluetooth', { deviceName })` (payload bytes are not parsed).
- **Compatibility:** Works in Chromium browsers (Chrome/Edge on desktop & Android) over `https://` or `localhost` with a user gesture. **Not supported on iOS Safari or Firefox.**
- **ESP32 Compatibility:** An ESP32 acting as a BLE GATT server advertising a custom service UUID and a `NOTIFY` characteristic **is compatible without modifying the OpenSOS frontend**, provided the user enters the matching Service UUID and Characteristic UUID in **Bluetooth → Advanced settings**.
- **Recommended Smallest Change for Navicane:** Define default Navicane GATT UUIDs (and optional `namePrefix: 'Navicane'`) in `src/devices/ble.js` so users do not have to type UUIDs manually, while keeping Advanced settings overrideable.

## C. Hardware Integration Recommendation

| Criterion | BLE (ESP32 Peripheral) | Wi-Fi (ESP32 → Relay → App) |
|---|---|---|
| Internet required | No (phone needs internet only for email alert) | Yes (both ESP32 & phone need network) |
| Power consumption | Low (deep sleep + BLE advertising/notify) | High (Wi-Fi association + TLS handshake) |
| Range | ~10 m (paired to user's phone) | Anywhere with Wi-Fi + internet |
| Mobile browser support | Android Chrome/Edge only (no iOS Safari) | All browsers (WebSocket) |
| Latency & reliability | Direct local link; fast | Depends on Wi-Fi, DNS, and relay uptime |

**Recommendation for Initial Prototype:**
Use **Wi-Fi (`POST /trigger` → Relay → WebSocket)** as the primary cross-platform demo/prototype path if iOS testing is needed, and **BLE GATT Notify** as the primary wearable/offline-capable cane trigger for Android Chrome/Edge. For Navicane production, BLE requires a native wrapper (Capacitor/React Native) to support iOS reliably.
