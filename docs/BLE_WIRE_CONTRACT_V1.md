# NAVICANE — Authoritative BLE Wire Protocol Contract (Version 1)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §3 & §5  
**Version:** 1.0.0 (Frozen)  
**Encoding:** UTF-8 JSON  
**Maximum Payload:** 256 bytes  
**Negotiated MTU:** 247 bytes (BLE 4.2 / 5.0 ATT MTU)  
**Status:** **AUTHORITATIVE & FROZEN ACROSS ALL SUBSYSTEMS**

---

## 1. Architectural History & Format Clarification

During early exploratory prototyping (Phase 2), a 24-byte binary packed struct was drafted for low-throughput links. However, for interoperability across Web Bluetooth API, Android BluetoothGatt, iOS CoreBluetooth, and FastAPI ingestion, Developer A standardized and implemented the **UTF-8 JSON Wire Protocol (Version 1)**.

All production firmware encoders (`telemetry_protocol.h`), web parsers (`telemetryProtocol.js`), Android parsers (`TelemetryParser.kt`), iOS parsers (`TelemetryProtocol.swift`), and backend adapters (`adapter.py`) operate on this single, frozen JSON contract.

---

## 2. Standard 128-bit GATT Service & Characteristic UUIDs

Base UUID: `0000XXXX-6E61-7669-6361-6E6500000000` (`"navicane"` in ASCII hex)

| Characteristic Name | UUID | Permissions | Properties | Direction | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NAVICANE Primary Service** | `0000FE60-6E61-7669-6361-6E6500000000` | — | — | — | Primary GATT Service |
| **Sensor Telemetry** | `0000FE61-6E61-7669-6361-6E6500000000` | Read-Only | Read, Notify | ESP32 $\to$ Client | 4-channel ultrasonic distance & health |
| **Device Control** | `0000FE62-6E61-7669-6361-6E6500000000` | Write-Only | Write, Write Without Response | Client $\to$ ESP32 | Configuration, buzzer test, servo sweep |
| **Device Status** | `0000FE63-6E61-7669-6361-6E6500000000` | Read-Only | Read, Notify | ESP32 $\to$ Client | System health, degraded sensor count, FW version |
| **Emergency SOS Event** | `0000FE64-6E61-7669-6361-6E6500000000` | Read-Only | Read, Notify | ESP32 $\to$ Client | High-priority SOS trigger event |
| **Button Event** | `0000FE65-6E61-7669-6361-6E6500000000` | Read-Only | Read, Notify | ESP32 $\to$ Client | Assistant & short-press tactile feedback |
| **Client Characteristic Config (CCCD)** | `00002902-0000-1000-8000-00805F9B34FB` | Read/Write | — | Client $\to$ ESP32 | Enable/disable notifications |

---

## 3. Wire Framing & Protocol Rules

1. **Protocol Version Field (`v`):** Integer `1`. Any payload where `v != 1` must be rejected immediately without processing.
2. **Monotonic Sequence (`seq`):** Unsigned 32-bit/64-bit integer monotonically incrementing per event. Receivers must discard duplicate (`seq <= last_seen_seq`) frames to prevent replays.
3. **Device Timestamp (`ts`):** Unsigned integer representing milliseconds elapsed since ESP32 MCU boot (`millis()`).
4. **No Silent Truncation:** If a frame exceeds the buffer capacity (256 bytes), the encoder returns `false` and suppresses transmission rather than emitting corrupt JSON.

---

## 4. Message Schemas & Payload Specifications

### 4.1 Sensor Telemetry (`kCharSensorTelemetryUuid`: `FE61`)
Emitted periodically at $150\,\text{ms}$ intervals.

**Wire Format:**
```json
{
  "v": 1,
  "type": "SENSOR_TELEMETRY",
  "seq": 42,
  "ts": 1050,
  "s": [
    {"id": "F", "cm": 115, "q": "OK", "h": "OK", "t": 1000},
    {"id": "L", "cm": 80,  "q": "OK", "h": "OK", "t": 1015},
    {"id": "R", "cm": 150, "q": "OK", "h": "OK", "t": 1030},
    {"id": "D", "cm": 95,  "q": "OK", "h": "OK", "t": 1045}
  ]
}
```

**Degraded / Timeout Example:**
```json
{
  "v": 1,
  "type": "SENSOR_TELEMETRY",
  "seq": 43,
  "ts": 2050,
  "s": [
    {"id": "F", "cm": null, "q": "FLT", "h": "DEG", "t": 2000},
    {"id": "L", "cm": null, "q": "TO",  "h": "OK",  "t": 2015},
    {"id": "R", "cm": 100,  "q": "OK",  "h": "OK",  "t": 2030},
    {"id": "D", "cm": null, "q": "OOR", "h": "OK",  "t": 2045}
  ]
}
```

#### Field Definitions:
- `id` (Channel ID):
  - `"F"`: Forward / Front Sensor
  - `"L"`: Left Lateral Sensor
  - `"R"`: Right Lateral Sensor
  - `"D"`: Downward / Drop-off Sensor
- `cm` (Distance): Integer centimeters ($0\text{--}450\,\text{cm}$). `null` if invalid, out-of-range, or timed out.
- `q` (Quality Code):
  - `"OK"`: Valid echo received within normal operating bounds ($2\text{--}400\,\text{cm}$).
  - `"OOR"`: Out of range ($>400\,\text{cm}$ or no obstacle reflection).
  - `"TO"`: Transducer pulse timeout ($>30\,\text{ms}$ echo wait).
  - `"FLT"`: Hardware / electrical driver fault.
- `h` (Health Code):
  - `"OK"`: Transducer healthy.
  - `"DEG"`: Degraded sensor ($3+$ consecutive failed reads; system operates in degraded mode).

---

### 4.2 Emergency SOS Event (`kCharSosEventUuid`: `FE64`)
Emitted **only** when the user long-presses ($\ge 1500\,\text{ms}$) the physical emergency button on the cane.

**Wire Format:**
```json
{
  "v": 1,
  "type": "SOS_EVENT",
  "seq": 101,
  "ts": 15420,
  "eventId": "sos_101_15420"
}
```

**Strict Isolation Rule:**  
`SOS_EVENT` frames must **never** be transmitted or accepted on the telemetry characteristic (`FE61`) or the telemetry REST endpoint (`/devices/{id}/events`). Mobile clients must route `SOS_EVENT` exclusively to `POST /api/v1/sos`.

---

### 4.3 Environment Decision State
Emitted at $200\,\text{ms}$ intervals or on state change:
```json
{
  "v": 1,
  "type": "ENVIRONMENT_STATE",
  "seq": 88,
  "ts": 12000,
  "state": "WALL_TRACKING",
  "q": 92,
  "f": 0,
  "l": 1,
  "r": 0,
  "lw": "TRACKING",
  "rw": "UNKNOWN",
  "g": 0,
  "ev": 2
}
```

---

### 4.4 Alert State
Emitted immediately upon obstacle hazard or feedback trigger:
```json
{
  "v": 1,
  "type": "ALERT_STATE",
  "seq": 94,
  "ts": 12150,
  "id": 1002,
  "cat": 2,
  "prio": 3,
  "src": 1,
  "life": 1,
  "bz": 2,
  "vib": 2,
  "led": 1
}
```

---

### 4.5 Device Status (`kCharDeviceStatusUuid`: `FE63`)
```json
{
  "v": 1,
  "type": "DEVICE_STATUS",
  "seq": 1,
  "ts": 500,
  "ok": 4,
  "deg": 0,
  "fw": "1.0.0"
}
```

---

## 5. Subsystem Implementation Concordance

| Subsystem | Source File | Parser / Serializer | Wire Format Verified |
| :--- | :--- | :--- | :---: |
| **Firmware C++** | `firmware/include/navicane/ble/telemetry_protocol.h` | `TelemetryEncoder::encodeSensorTelemetry` | **UTF-8 JSON v1** |
| **Web Dashboard** | `src/devices/ble/telemetryProtocol.js` | `decodeTelemetryPayload` | **UTF-8 JSON v1** |
| **Android App** | `mobile/android/.../bluetooth/TelemetryParser.kt` | `TelemetryParser.parse` | **UTF-8 JSON v1** |
| **iOS App** | `mobile/ios/.../NavicaneCore/TelemetryProtocol.swift` | `TelemetryParser.parse` | **UTF-8 JSON v1** |
| **Backend API** | `backend/app/events/adapter.py` | `DeviceEventAdapter.ingest_event` | **UTF-8 JSON v1** |

---

## 6. Representative Test Byte Frames

The following exact byte frames are emitted by the firmware and verified across unit test suites:

1. **Standard 4-Channel Telemetry (175 bytes):**
   ```text
   {"v":1,"type":"SENSOR_TELEMETRY","seq":42,"ts":1050,"s":[{"id":"F","cm":115,"q":"OK","h":"OK","t":1000},{"id":"L","cm":80,"q":"OK","h":"OK","t":1015},{"id":"R","cm":150,"q":"OK","h":"OK","t":1030},{"id":"D","cm":95,"q":"OK","h":"OK","t":1045}]}
   ```
2. **Degraded Sensor Telemetry (185 bytes):**
   ```text
   {"v":1,"type":"SENSOR_TELEMETRY","seq":43,"ts":2050,"s":[{"id":"F","cm":null,"q":"FLT","h":"DEG","t":2000},{"id":"L","cm":null,"q":"TO","h":"OK","t":2015},{"id":"R","cm":100,"q":"OK","h":"OK","t":2030},{"id":"D","cm":null,"q":"OOR","h":"OK","t":2045}]}
   ```
3. **Emergency SOS Event (68 bytes):**
   ```text
   {"v":1,"type":"SOS_EVENT","seq":101,"ts":15420,"eventId":"sos_101_15420"}
   ```
