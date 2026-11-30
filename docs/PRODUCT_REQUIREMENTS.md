# NAVICANE Product Requirements & Traceability Matrix (PRTM)

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Requirements Baseline

---

## 1. Product Boundaries & Safety Intent

NAVICANE is an **assistive orientation and emergency-response mobility prototype**.
- **It is NOT a certified medical device**, autonomous navigator, or a substitute for professional Orientation and Mobility (O&M) cane training or trained guide dogs.
- It does **not** guarantee collision avoidance under all operating environments.
- Environmental warnings must be treated as auxiliary sensory cues to assist the cane user's tactile exploration.

---

## 2. Requirements Traceability Matrix

| Req ID | Category | Requirement Statement | Verification Method | Target Component |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-LOC-01** | Local Assistance | The local obstacle detection and feedback loop must operate completely independently of phone connection, internet, backend, or cloud services. | Bench test: Disconnect phone and Wi-Fi; verify obstacle buzz/haptic triggers within <100ms. | ESP32 Firmware |
| **REQ-LOC-02** | Local Assistance | The system must distinguish between "immediate hazard" ($<0.6\,\text{m}$) and "early warning" ($0.6\,\text{m}$–$1.5\,\text{m}$) using distinguishable feedback pulses. | Scenario test: Approach obstacle; confirm distinct haptic patterns. | ESP32 Firmware / Actuators |
| **REQ-LOC-03** | Local Assistance | A sensor fault, dropout, or disconnected wire must never be reported as a "clear safe path"; it must trigger a degraded sensor alert. | Physical test: Disconnect echo wire; verify warning LED/haptic state. | ESP32 Firmware (`sensor_validation`) |
| **REQ-LOC-04** | Local Assistance | Wall-end detection must require sustained observation change ($>3$ consecutive cycles), preventing false-positive triggers from single missed samples. | Lab bench test: Introduce artificial 1-frame dropout; confirm state machine holds `WALL_TRACKING`. | ESP32 Firmware (`wall_awareness`) |
| **REQ-CON-01** | Connected SOS | Pressing the physical SOS button for $>1.5\,\text{s}$ must dispatch an authenticated BLE event with unique `eventId` and incremented `sequence`. | BLE sniffer / App logs: Verify event payload and deduplication sequence. | ESP32 BLE / Mobile App |
| **REQ-CON-02** | Connected SOS | The mobile app must forward the SOS event to the backend and immediately request high-accuracy GNSS location from the OS. | End-to-end test: Trigger SOS; verify backend creates session and logs location capture. | Mobile App / Backend |
| **REQ-CON-03** | Connected SOS | If GPS is disabled or unavailable, an initial emergency alert must still be dispatched immediately, flagged with `location_status: "UNAVAILABLE"`. | Mobile test: Revoke location permission; verify Telegram alert arrives with unavailable status warning. | Backend / Telegram Bot |
| **REQ-CON-04** | Connected SOS | While SOS session is active, the system schedules recurring location updates at an agreed 10-minute cadence. | Integration test: Monitor session updates over 30 minutes. | Backend Scheduler / Mobile App |
| **REQ-CON-05** | Connected SOS | Authorized caregivers can terminate location sharing via a Telegram inline button or web dashboard. Once committed, all future scheduled sends are invalidated. | End-to-end test: Caregiver taps "Stop Sharing"; confirm no subsequent location alerts fire. | Telegram Bot / Backend DB |
| **REQ-ACT-01** | Assistant Action | Pressing the Assistant button must transmit an `ASSISTANT_PRESSED` event triggering a supported mobile OS action (voice fallback, calling handoff, or map walking route). | Real-device test: Confirm action on Android and iOS within permitted OS limits. | Mobile App |
| **REQ-SEC-01** | Security & Privacy | No credentials, API tokens, or hardcoded secrets may exist in client bundles, public Git commits, or firmware binaries. | Automated secret scanner / code review. | All Components |
