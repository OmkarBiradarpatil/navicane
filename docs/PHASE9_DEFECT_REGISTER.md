# NAVICANE — Phase 9 Defect & Risk Register

**Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §9  
**Audit Date:** November 30, 2026  
**Auditor:** Principal Systems Integration Engineer & Security Architect  
**Scope:** Developer A (Phases 1–5) and Developer B (Phases 6–8) Joint Integration  

---

## 1. Defect Severity Classification Matrix

| Severity | Definition | Policy / Resolution Criteria |
| :--- | :--- | :--- |
| **P0 (Critical / Blocker)** | Severe safety hazard, hardware electrical damage risk, or catastrophic architectural contradiction. | **Must block physical hardware deployment** and production release. Workarounds strictly prohibited on physical benches. |
| **P1 (High / Integration)** | System integration gap, missing end-to-end communication layer, or data-loss vulnerability under network partition. | **Required to be closed during Phase 9 software integration** prior to release qualification. |
| **P2 (Medium / Polish)** | Performance optimization, UX enhancement, or non-critical edge-case resilience improvement. | May be addressed in Phase 10 or deferred to post-MVP roadmap. |
| **P3 (Low / Trivial)** | Minor documentation typo, code style discrepancy, or aesthetic UI spacing inconsistency. | Backlog items for ongoing maintenance. |

---

## 2. P0 Defects (Hardware Safety & Critical Architectural Contradictions)

### DEF-P0-01: Severe GPIO Pinout Contradiction Between Inventory & Firmware Configuration
- **Component:** Firmware Configuration (`firmware/include/navicane/config/hardware_profile.h`) vs Hardware Bill of Materials (`docs/HARDWARE_INVENTORY.md`).
- **Discrepancy Detail:**
  - Forward Sensor Trigger: Inventory says `GPIO 5`; Firmware defines `GPIO 27`.
  - Forward Sensor Echo: Inventory says `GPIO 18`; Firmware defines `GPIO 14`.
  - Left Sensor Trigger: Inventory says `GPIO 17`; Firmware defines `GPIO 27` (shared trigger conflict).
  - Left Sensor Echo: Inventory says `GPIO 19`; Firmware defines `GPIO 12`.
  - Pan Servo PWM: Inventory says `GPIO 13`; Firmware defines `GPIO 21`.
  - Emergency SOS Button: Inventory says `GPIO 34`; Firmware defines `GPIO 35`.
- **Impact:** Flashing firmware built from current codebase onto a board wired to `HARDWARE_INVENTORY.md` will result in complete sensor silence, non-functioning emergency SOS button, servo runaway, and potential GPIO driver pin contention.
- **Safety Gate Action:** Tripped Hardware Safety Gate 1 (`hardwareVerified = false`). Flashing physical ESP32 strictly blocked until pin assignments are synchronized and verified on physical hardware by Developer A.
- **Status:** **OPEN / BLOCKED (HARDWARE GATE 1)**

### DEF-P0-02: Missing Voltage Divider / Level Shifting on 5V HC-SR04 Echo Lines
- **Component:** Electrical Schematic & Sensor Interconnect (`HC-SR04` ultrasonic transducers to `ESP32-WROOM-32D`).
- **Description:** HC-SR04 sensors are powered from a $+5\,\text{V}$ rail. The `ECHO` output pin outputs $+5\,\text{V}$ TTL logic. The ESP32 MCU inputs are strictly rated for $3.3\,\text{V}$ maximum ($V_{IH,\max} = V_{DD} + 0.3\,\text{V} \approx 3.6\,\text{V}$). Direct connection without a resistor voltage divider ($1\,\text{k}\Omega / 2\,\text{k}\Omega$) or level shifter will over-volt the ESP32 GPIO input pads, degrading silicon over time and risking permanent latch-up.
- **Remediation Required:** Physical breadboard/PCB must include inline $1\,\text{k}\Omega : 2\,\text{k}\Omega$ voltage dividers on all 4 Echo channels prior to connecting transducers.
- **Status:** **OPEN / HARDWARE REQUIREMENT**

### DEF-P0-03: GPIO 34/35 Input-Only Pin Pull-Up Invalidation
- **Component:** ESP32 Hardware Design & SOS Button Circuit.
- **Description:** In `firmware/include/navicane/config/hardware_profile.h`, the emergency button is configured on GPIO 35 (or GPIO 34 in inventory). ESP32 GPIO pins 34, 35, 36, and 39 are input-only pads and lack internal pull-up (`INPUT_PULLUP`) and pull-down circuitry. If wired as an active-low switch directly to ground without an external $10\,\text{k}\Omega$ physical pull-up resistor to $3.3\,\text{V}$, the pin floats, generating continuous spurious SOS interrupts or failing to register button presses.
- **Remediation Required:** Hardware design must mandate an external $10\,\text{k}\Omega$ pull-up resistor connected between $3.3\,\text{V}$ and the button sense pin.
- **Status:** **OPEN / HARDWARE REQUIREMENT**

### DEF-P0-04: Unauthenticated and Unencrypted BLE Link Wire Protocol
- **Component:** Bluetooth Low Energy Telemetry & SOS Characteristic (`firmware/src/ble/telemetry_service.cpp`).
- **Description:** BLE peripheral advertises in `Just Works` mode without passkey authentication or encryption. While acceptable for a ₹0 academic prototype, an attacker within 10 meters could sniff proximity telemetry or inject spurious SOS triggers via BLE GATT writes if write permissions are enabled without cryptographic signatures.
- **Mitigation Implemented:** Strict schema validation, monotonic sequence number checking, and rate-limiting on the mobile companion layer and cloud backend prevent replay attacks and message floods.
- **Status:** **ACCEPTED ARCHITECTURAL PROTOTYPE LIMITATION** (Documented in Threat Model §4).

---

## 3. P1 Defects (Integration Gaps — Resolved in Phase 9)

### DEF-P1-01: Missing Backend Telemetry Event Ingestion Endpoint
- **Component:** Backend API (`backend/app/api/v1/router.py`).
- **Previous State:** `POST /api/v1/devices/{device_id}/events` returned HTTP 501 Not Implemented. Developer A's edge web app and mobile companion had no backend sink for sensor telemetry, obstacles, or battery health.
- **Resolution in Phase 9:** Implemented production-grade `DeviceEventAdapter` and REST endpoint in `backend/app/api/v1/router.py` and `backend/app/events/adapter.py`. Includes:
  - Strict Pydantic schema validation (`SensorObservationItemIn`, `DeviceEventIn`).
  - Owner authorization check (`verify_device_owner`).
  - Sliding-window in-memory deduplication cache.
  - Strict isolation: Explicit rejection of `SOS_EVENT` with HTTP 400 Bad Request to preserve emergency pipeline integrity.
- **Verification:** Validated by `backend/tests/test_phase9_event_ingestion.py` (3/3 passed).
- **Status:** **CLOSED / VERIFIED (PHASE 9)**

### DEF-P1-02: Missing Mobile Companion HTTP Networking Layer
- **Component:** Mobile Applications (`mobile/android` and `mobile/ios`).
- **Previous State:** Android and iOS apps implemented UI views and BLE parsers, but lacked HTTP client implementations to transmit paired device events, trigger SOS alerts, or push location breadcrumbs to the FastAPI backend.
- **Resolution in Phase 9:**
  - Android: Implemented `NavicaneApiClient.kt` using standard zero-dependency `HttpURLConnection` (complying with ₹0 budget). Covers user auth, device pairing, SOS creation, location updates, and sharing termination.
  - iOS: Implemented `NavicaneApiClient.swift` using native `URLSession` async/await architecture.
- **Verification:** Unit tested in `NavicaneMobileUnitTest.kt` and cross-verified via `test_phase9_e2e_integration.py`.
- **Status:** **CLOSED / VERIFIED (PHASE 9)**

### DEF-P1-03: Lack of Durable Offline SOS Queue Persistence on Mobile
- **Component:** Mobile Emergency Handler (`mobile/android/app/src/main/java/com/navicane/mobile/emergency/SosEventHandler.kt`).
- **Previous State:** SOS events were kept only in volatile in-memory queues (`ConcurrentLinkedQueue`). If an SOS was triggered in an elevator or subway without cellular signal and the OS terminated the app process, the emergency event was permanently lost.
- **Resolution in Phase 9:** Implemented durable JSON serialization and disk-backed offline queue (`sos_offline_queue.json`).
  - Implemented `saveToStorage(context)` and `loadFromStorage(context)`.
  - Queue persists across process kills and device reboots.
  - Auto-retries upon cellular/network recovery.
- **Verification:** Verified via `NavicaneMobileUnitTest.kt` test case `durableSosQueueSerializationAndRecovery`.
- **Status:** **CLOSED / VERIFIED (PHASE 9)**

---

## 4. P2 Defects (Resilience, UX & Operational Polish)

### DEF-P2-01: Web Bluetooth Auto-Reconnect Backoff
- **Component:** Edge Frontend (`src/services/ble-client.js`).
- **Observation:** If the ESP32 disconnects unexpectedly (e.g., cane moves out of range), the Web Bluetooth client requires manual user interaction to reconnect due to browser security restrictions on the Web Bluetooth API (`requestDevice()` requires user gesture).
- **Impact:** Web dashboard cannot automatically reconnect in the background without user clicking "Connect Cane".
- **Remediation / Workaround:** Documented as browser platform constraint. Dedicated reconnection prompt button provided on the UI.
- **Status:** **OPEN / ACCEPTED PLATFORM LIMITATION**

### DEF-P2-02: iOS BackgroundTasks Framework Scheduling
- **Component:** iOS App (`mobile/ios/Sources/NavicaneApp/`).
- **Observation:** When the iOS app is backgrounded, CoreLocation updates continue via background location permission, but periodic HTTP telemetry updates may be throttled by iOS power management.
- **Remediation:** Integrate Apple `BGTaskScheduler` framework in Phase 10 for guaranteed background dispatch intervals.
- **Status:** **OPEN / SCHEDULED FOR PHASE 10**

### DEF-P2-03: Celery Redis Broker Cluster Support
- **Component:** Backend Distributed Worker (`backend/app/worker.py`).
- **Observation:** Celery is currently configured for a single Redis instance (`redis://redis:6379/0`). In a multi-node production deployment, a Redis Sentinel or Redis Cluster setup is required for high availability.
- **Remediation:** Validated with single Redis container; cluster configuration deferred to production deployment phase.
- **Status:** **OPEN / SCHEDULED FOR PRODUCTION OPS**

---

## 5. Defect Summary Table

| Defect ID | Severity | Category | Title | Phase 9 Status |
| :--- | :---: | :--- | :--- | :--- |
| **DEF-P0-01** | **P0** | Hardware | Pinout contradiction between inventory and firmware config | **OPEN (Safety Gate Tripped)** |
| **DEF-P0-02** | **P0** | Electrical | Missing $5\text{V} \to 3.3\text{V}$ voltage dividers on Echo pins | **OPEN (Hardware Requirement)** |
| **DEF-P0-03** | **P0** | Electrical | Missing physical pull-up on input-only GPIO 34/35 | **OPEN (Hardware Requirement)** |
| **DEF-P0-04** | **P0** | Security | Unencrypted BLE GATT communication link | **ACCEPTED (Prototype Bound)** |
| **DEF-P1-01** | **P1** | Backend | Missing `POST /api/v1/devices/{id}/events` telemetry endpoint | **RESOLVED & VERIFIED** |
| **DEF-P1-02** | **P1** | Mobile | Missing mobile-to-backend HTTP networking layer | **RESOLVED & VERIFIED** |
| **DEF-P1-03** | **P1** | Mobile | Missing durable offline SOS queue persistence on disk | **RESOLVED & VERIFIED** |
| **DEF-P2-01** | **P2** | Frontend | Web Bluetooth auto-reconnect requires user gesture | **ACCEPTED (Browser Limit)** |
| **DEF-P2-02** | **P2** | Mobile | iOS background execution throttling | **DEFERRED (Phase 10)** |
| **DEF-P2-03** | **P2** | Ops | Redis single-instance broker | **DEFERRED (Production)** |
