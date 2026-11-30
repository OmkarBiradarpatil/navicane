# NAVICANE — Phase 9 Comprehensive Test Plan

**Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §9  
**Phase:** Phase 9 (Full System Integration & End-to-End Validation)  
**Date:** November 30, 2026  
**Execution Lead:** Principal Systems Integration Engineer  

---

## 1. Test Scope & Categorization Taxonomy

In accordance with strict project safety rules (§0.2), all tests are categorized by execution reality. Simulated or host-compiled tests are never represented as physical hardware passes:

| Category Code | Execution Methodology | Test Reality & Environmental Scope |
| :--- | :--- | :--- |
| **PHY-HW** | Physical Hardware Test | Executed on physically wired ESP32 cane prototype with ultrasonic transducers and actuators. |
| **PHY-AND** | Physical Android Test | Executed on physical Android smartphone running Android 12+ with Bluetooth LE and GPS fix. |
| **PHY-IOS** | Physical iOS Test | Executed on physical Apple iPhone running iOS 16+ with CoreBluetooth and CoreLocation. |
| **AUT-UNIT** | Automated Unit Test | Executed locally via MinGW C++14 host test runner, Pytest, or Node.js. |
| **AUT-INT** | Automated Integration Test | Cross-subsystem integration test executed in memory or local test harness. |
| **MOCK-SYS** | Mock / Simulator Test | Executed using simulated sensor streams, mock BLE frames, or simulated GPS data. |
| **STAT-AUD** | Static Code Inspection | Architectural audit, schema verification, and git differential analysis. |
| **NOT-EXEC** | Not Executed / Blocked | Hardware or third-party service unavailable; scenario blocked by safety gate. |

---

## 2. Test Verification Tracks

### Track 1: Hardware Safety & Electrical Compatibility Gate
- **GATE-01:** GPIO Pinout Mapping Reconciliation (`HARDWARE_INVENTORY.md` vs `hardware_profile.h`).
- **GATE-02:** Echo Voltage Divider / Level Shifting ($5\,\text{V} \to 3.3\,\text{V}$).
- **GATE-03:** Power Rail Isolation & Common Ground (5V Boost, SG90 servo, TP4056 charging).
- **GATE-04:** Input-Only Pin Safety (GPIO 34 / 35 button pull-up configuration).

### Track 2: Firmware & Sensor Local Intelligence (Phases 2–4)
- **FW-01:** Median filter 3-sample window acoustic spike rejection (`test_phase2a.cpp`).
- **FW-02:** Ultrasonic sensor validation, out-of-range detection, timeout fault, and degraded health recovery (`test_phase2a.cpp`).
- **FW-03:** 4-sensor non-blocking 50ms sequential round-robin scheduler (`test_phase2b.cpp`).
- **FW-04:** SG90 micro-servo actuation and sweep limits (`test_phase2b.cpp`).
- **FW-05:** BLE wire protocol 4-channel telemetry encoding and 240-byte MTU bound (`test_phase2c.cpp`).
- **FW-06:** Obstacle rate-of-closure calculation and zone classification (`test_phase3.cpp`).
- **FW-07:** Lateral parallel wall tracking and doorway/wall-end gap detection (`test_phase3.cpp`).
- **FW-08:** Alert priority preemption (Emergency > Critical > Warning > Info) (`test_phase4.cpp`).
- **FW-09:** Feedback coordinator null-safety when actuators are unpopulated (`test_phase4.cpp`).
- **FW-10:** Physical button debounce (40ms) and long-press (1500ms) timing (`test_phase4.cpp`).

### Track 3: Edge Web Monitoring UI (Phases 2C–4)
- **WEB-01:** Web Bluetooth API telemetry frame decoding (`test-ble-telemetry.mjs`).
- **WEB-02:** Sensor monitoring dashboard real-time range visualizer (`SensorMonitor.jsx`).
- **WEB-03:** Environmental awareness obstacle zone display (`EnvironmentAwareness.jsx`).
- **WEB-04:** Multimodal alert state indicator (`AlertCenter.jsx`).
- **WEB-05:** Production bundle compilation integrity (`vite build`).

### Track 4: Mobile Companion Applications (Phase 5)
- **MOB-01:** Android BLE parsing with null distance and fault tolerance (`NavicaneMobileUnitTest.kt`).
- **MOB-02:** Android monotonic BLE sequence tracker and duplicate rejection (`NavicaneMobileUnitTest.kt`).
- **MOB-03:** Android SOS event deduplication and missing GPS handling (`NavicaneMobileUnitTest.kt`).
- **MOB-04:** Android durable offline SOS queue serialization and restart recovery (`SosEventHandler.kt`).
- **MOB-05:** Android HTTP REST API client integration (`NavicaneApiClient.kt`).
- **MOB-06:** iOS CoreBluetooth manager, Codable frame decoder, and API client (`NavicaneApiClient.swift`).

### Track 5: Cloud Backend & SOS Orchestration (Phases 6–8 & 9)
- **BE-01:** Database migration execution and schema validation (Alembic `0001`–`0004`).
- **BE-02:** JWT registration, login, scrypt password hashing, and atomic refresh-token rotation.
- **BE-03:** Device pairing and strict IDOR owner isolation (`POST /api/v1/devices/pair`).
- **BE-04:** Device telemetry event ingestion endpoint (`POST /api/v1/devices/{id}/events`).
- **BE-05:** Strict isolation rule: Telemetry endpoint rejects `SOS_EVENT` with HTTP 400.
- **BE-06:** Idempotent SOS session creation and duplicate request rejection (`POST /api/v1/sos`).
- **BE-07:** Degraded location handling (session marks `ACTIVE_WITH_DEGRADED_LOCATION`).
- **BE-08:** Pre-send race guard: Stop-sharing immediately prevents scheduled cadence dispatches.
- **BE-09:** Atomic stop-sharing execution cancels all pending cadence jobs in SQL.
- **BE-10:** Subsequent location updates on stopped sessions rejected with HTTP 409 Conflict.
- **BE-11:** Telegram delivery formatting, OpenStreetMap link generation, and inline keyboard.
- **BE-12:** Telegram callback authorization and stop-sharing command handling.
- **BE-13:** Rate limiting sliding-window defense and in-process fallback observability.
- **BE-14:** Master full-system connected emergency E2E integration workflow (`test_phase9_e2e_integration.py`).
