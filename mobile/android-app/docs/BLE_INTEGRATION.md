# BLE Integration Specification (ESP32 GATT v1)

## Approved Service & Characteristics

Source of truth: `firmware/include/navicane/ble/telemetry_protocol.h` and `HARDWARE_HANDOVER.md`.

| Role | UUID | Properties | Usage |
| :--- | :--- | :--- | :--- |
| Service | `0000fe60-6e61-7669-6361-6e6500000000` | Primary | NAVICANE GATT v1 |
| `SENSOR_TELEMETRY` | `0000fe61-6e61-7669-6361-6e6500000000` | `READ \| NOTIFY` | 4-ch ultrasonic (`F`, `L`, `R`, `D`) |
| `DEVICE_CONTROL` | `0000fe62-6e61-7669-6361-6e6500000000` | `WRITE \| WRITE_NR` | `FALL_OK`, `FALL_SOS` commands |
| `DEVICE_STATUS` | `0000fe63-6e61-7669-6361-6e6500000000` | `READ \| NOTIFY` | Healthy/degraded counts, FW, MPU |
| `SOS_EVENT` | `0000fe64-6e61-7669-6361-6e6500000000` | `READ \| NOTIFY` | Physical/auto SOS trigger |
| `BUTTON_EVENT` | `0000fe65-6e61-7669-6361-6e6500000000` | `READ \| NOTIFY` | Short-press & fall ack |

## Protocol Guarantees

- Negotiates ATT MTU `247` bytes; rejects payloads `> 256` bytes.
- Validates `v == 1`, non-negative `seq`, and known `type`.
- `SequenceTracker` rejects `seq <= lastSeq`.
- `SosEventDeduplicator` rejects duplicate `eventId` and non-increasing `seq`.
- Only a validated `SOS_EVENT` triggers automatic SOS; `SENSOR_TELEMETRY` never triggers SOS.
