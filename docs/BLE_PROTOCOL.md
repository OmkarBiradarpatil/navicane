# NAVICANE Bluetooth Low Energy (BLE) Protocol Specification

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. GATT Service Architecture

NAVICANE acts as a **GATT Server (Peripheral)** advertising with device name `Navicane-XXXX` (where `XXXX` is the lower 2 bytes of the ESP32 MAC address).

### Standard 128-bit UUID Assignments
* **Primary Service UUID:**  
  `0000FE60-6E61-7669-6361-6E6500000000` (`FE60` - NAVICANE Primary Service)
* **Event Notification Characteristic (`EVT_NOTIFY`):**  
  `0000FE61-6E61-7669-6361-6E6500000000` (Properties: `NOTIFY`, `READ`)
* **Device Command Characteristic (`CMD_WRITE`):**  
  `0000FE62-6E61-7669-6361-6E6500000000` (Properties: `WRITE`, `WRITE_WITHOUT_RESPONSE`)
* **Device Health & Battery Characteristic (`HEALTH_READ`):**  
  `0000FE63-6E61-7669-6361-6E6500000000` (Properties: `READ`, `NOTIFY`)

---

## 2. Event Payload Schema (Firmware to Mobile)

When an event occurs, the ESP32 notifies subscribers via `EVT_NOTIFY`. The payload format is a compact UTF-8 JSON object (or 16-byte packed binary frame for constrained transport):

```json
{
  "v": 1,
  "dev": "NVCN-E4A2",
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "seq": 104,
  "evt": "SOS_PRESSED",
  "ts": 1733000000,
  "bat": 84,
  "fw": "1.0.0"
}
```

### Supported Event Types (`evt`)
| Event Identifier | Meaning / Trigger Source | Mobile Action |
| :--- | :--- | :--- |
| `SOS_PRESSED` | Physical SOS button pressed $\ge 1.5\,\text{s}$ | Acquire GPS $\rightarrow$ POST to Backend SOS endpoint $\rightarrow$ Notify Telegram. |
| `SOS_CANCELLED` | User held cancel combination ($3\,\text{s}$) | Send abort request to backend. |
| `ASSISTANT_PRESSED`| Physical Assistant button tapped | Invoke OS voice fallback / trigger configured mobile assistant workflow. |
| `BATTERY_LOW` | Battery voltage dropped $< 3.3\,\text{V}$ | Display low battery alert in mobile app. |
| `SENSOR_FAULT` | Forward sensor failed self-test | Flag degraded hardware health to backend dashboard. |

---

## 3. Deduplication & Acknowledgement Lifecycle

```
ESP32 (Cane)                           Mobile App Central
     │                                         │
     ├─── EVT_NOTIFY [seq: 104, SOS_PRESSED] ──► (Stores seq: 104 in cache)
     │                                         │ (Dispatches to backend)
     ◄─── CMD_WRITE [ACK, seq: 104] ───────────┤
     │                                         │
     ▼ (Silences retry queue)
```

1. **Monotonic Sequence Numbers:** Each event increments `seq` by 1.
2. **Mobile Deduplication:** If the mobile app receives an event with an already processed `seq`, it replies with `ACK` immediately but **does not** create duplicate SOS sessions or alert deliveries.
3. **Firmware Retries:** If no `ACK` is received within $1500\,\text{ms}$, the firmware retries up to 3 times before persisting the event in offline flash storage.
