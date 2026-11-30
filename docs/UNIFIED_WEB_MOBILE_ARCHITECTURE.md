# NAVICANE Unified Web + Mobile Ecosystem Architecture

**Specification Version:** 1.1  
**Phase:** 5 (Native Mobile Companion & Unified Ecosystem)  
**Status:** Software Architecture Implemented

---

## 1. Ecosystem Overview

NAVICANE maintains two independent yet protocol-aligned applications communicating with the same ESP32 cane firmware and preparing for the Phase 6 authoritative backend:

| Application | Location | Stack | Primary Role |
| :--- | :--- | :--- | :--- |
| **NAVICANE Web PWA** | `src/` | React 18, Vite 5, Web Bluetooth | Desktop/Android Chromium monitoring, SOS web trigger, caregiver dashboard, companion app distribution portal. |
| **Native Android App** | `mobile/android/` | Kotlin, Jetpack Compose, `BluetoothGatt` | Native BLE central, background-capable device connection, phone GPS acquisition, walking Maps & `ACTION_DIAL` handoffs. |
| **Native iOS App** | `mobile/ios/` | Swift 5.9, SwiftUI, `CoreBluetooth` | Native iOS BLE central (`bluetooth-central`), `CoreLocation` phone GPS, Apple Maps & `tel://` handoffs. |

---

## 2. Authoritative Shared BLE GATT Contract (Protocol v1)

All three clients (Web, Android, iOS) consume the identical ESP32 GATT layout:
- **Primary Service:** `0000FE60-6E61-7669-6361-6E6500000000`
- **`SENSOR_TELEMETRY` (`FE61`):** Compact JSON frame (`v: 1`, `type: "SENSOR_TELEMETRY"`, `seq`, `ts`, `s: [{id, cm, q, h, t}]`)
- **`DEVICE_CONTROL` (`FE62`):** Future control commands (`WRITE` / `WRITE_NR`)
- **`DEVICE_STATUS` (`FE63`):** Device status & health summary
- **`SOS_EVENT` (`FE64`):** Dedicated emergency event (`SOS_EVENT`, `eventId`, `seq`, `ts`). **Strictly isolated from telemetry; telemetry can never trigger SOS.**
- **`BUTTON_EVENT` (`FE65`):** Physical SOS & Assistant button events

---

## 3. Platform Limitations & Honest Boundaries

1. **Android Background BLE & Location:** Requires runtime `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT` (API 31+), and `ACCESS_FINE_LOCATION` permissions. Continuous background execution requires a `connectedDevice` foreground service notification.
2. **iOS CoreBluetooth Limitations:** iOS `bluetooth-central` supports background peripheral notifications while suspended, but Apple restricts continuous unrestricted scanning and periodic background timers. Full Xcode compilation requires macOS.
3. **Offline & Phase 6 Readiness:** Both mobile apps preserve active SOS events locally when GPS or internet is unavailable (`SosEventHandler` offline queue) and never claim caregiver delivery until Phase 6 backend confirms.
