# NAVICANE — Virtual Device Lab Guide

## 1. Overview & Scope

The **Virtual Device Lab** serves as the central software-only testing interface for NAVICANE. It allows engineers to test device events, telemetry streaming, emergency SOS broadcasts, and Telegram alerts without requiring physical ESP32 boards, wiring, or sensor hardware.

**Safety Invariant:** All simulated events are explicitly marked `SIMULATED` or `DEMO TEST` to prevent confusing real caregivers or emergency responders.

---

## 2. Navigating to the Lab

The Virtual Device Lab is integrated directly into the standard 5-tab application shell:
- Click the **Virtual Lab** tab (flask icon `🧪`) in the bottom navigation bar.
- Direct route: `http://localhost:5173/#/virtual-lab`.

---

## 3. Simulator Controls & Backend Integration

### 1. Obstacle Distance Slider (Ultrasonic Simulation)
- **Range:** 10 cm to 300 cm.
- **Backend Flow:** Moving the slider sends a `SENSOR_TELEMETRY` event (`type: "SENSOR_TELEMETRY"`, `s: [{ id: "F", cm: value }]`) to `POST /api/v1/devices/{device_id}/events`.
- **Threshold Alerts:** At $\le 30\,\text{cm}$, the simulator triggers a critical proximity alert and logs a warning to the event timeline.

### 2. Fall Detection Toggle (IMU Simulation)
- **States:** `Normal` vs `Fall`.
- **Behavior:** Toggling triggers the cane impact sequence and logs an IMU orientation change event.

### 3. Water Detection Toggle (Soil Moisture Ground Probes)
- **States:** `Dry` vs `Water`.
- **Behavior:** Simulates detection of surface water or puddles at the cane tip.

### 4. Battery Level Slider
- **Range:** 0% to 100%.
- **Behavior:** Low battery alerts are triggered when falling below 15%.

### 5. Trigger SOS (Simulated)
- **Backend API:** Calls `POST /api/v1/sos` with `trigger_source: "virtual_device_lab"` and simulated coordinates (`12.9716° N, 77.5946° E`).
- **Orchestration:**
  1. Validates JWT authentication and ownership.
  2. Creates a persisted `SOSSession` with `emergency_status: "ACTIVE"`, `sharing_status: "ACTIVE"`.
  3. Creates a `LocationRecord` with source `simulated_gps`.
  4. Enqueues a `NotificationDelivery` for linked caregivers.
  5. Dispatches an alert via `@NavicaneCareBot` clearly labeled `[DEMO TEST]`.
  6. Returns the session ID to the Virtual Lab timeline.

### 6. Voice Assistant Trigger (Simulated)
- Sends a `DEVICE_STATUS` heartbeat (`state: "CONNECTED"`) to `POST /api/v1/devices/{device_id}/events`.
- Triggers Web Speech API synthesis summarizing current cane telemetry.

---

## 4. Deduplication & Idempotency Testing

The Virtual Device Lab generates a unique `idempotency_key` per SOS trigger. If repeated SOS presses occur within the debounce window, the backend acknowledges the event idempotently (`created: false`) without creating duplicate emergency sessions.
