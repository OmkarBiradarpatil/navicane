# NAVICANE Obstacle Detection Specification

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Local Processing Architecture

The obstacle processing pipeline executes entirely within the ESP32 local FreeRTOS environment. It does not block or depend on external communication.

```
+--------------------------------------------------------------------------+
|                       ESP32 LOCAL PROCESSING LOOP                        |
|                                                                          |
|  [Sensor Acquisition]  (Interval: 50 ms / 20 Hz)                         |
|           │                                                              |
|           ▼                                                              |
|  [Validation & Outlier Rejection]                                        |
|           │ (Valid distance d in meters)                                 |
|           ▼                                                              |
|  [Hysteresis & State Arbitrator]                                         |
|           │                                                              |
|           ├── d <= 0.60 m  ────────► STATE: HAZARD_CRITICAL               |
|           ├── 0.60 < d <= 1.50 m  ──► STATE: HAZARD_WARNING               |
|           ├── d > 1.50 m  ─────────► STATE: CLEAR_MONITORING             |
|           └── Sensor timeout / err ─► STATE: COVERAGE_DEGRADED            |
|           │                                                              |
|           ▼                                                              |
|  [Alert Manager Feedback Dispatcher]  (Latency target: < 80 ms)          |
+--------------------------------------------------------------------------+
```

---

## 2. Distance Bands & Hysteresis

To prevent alert chatter when an obstacle hovers near a boundary, the decision engine applies **dual-threshold Schmitt trigger hysteresis**:

| Boundary | Upper Trigger (Approaching) | Lower Recovery (Departing) | Active Feedback |
| :--- | :--- | :--- | :--- |
| **Critical Hazard** | $d \le 0.55\,\text{m}$ | $d \ge 0.65\,\text{m}$ | Rapid continuous vibration (100% duty) + high-pitch alarm |
| **Proximity Warning** | $d \le 1.45\,\text{m}$ | $d \ge 1.55\,\text{m}$ | Pulsed haptic feedback (200ms ON / 300ms OFF) |
| **Clear Path** | $d > 1.55\,\text{m}$ | $d > 1.55\,\text{m}$ | Actuators silent (normal walking state) |

### Persistence Filter
* A state promotion (e.g., `CLEAR_MONITORING` $\rightarrow$ `HAZARD_CRITICAL`) occurs immediately if two consecutive samples verify $d < 0.55\,\text{m}$ (latency $\approx 100\,\text{ms}$).
* A state demotion (e.g., `HAZARD_CRITICAL` $\rightarrow$ `CLEAR_MONITORING`) requires **3 consecutive samples** ($150\,\text{ms}$) verifying clear distance before silencing the alert. This prevents premature release when a sensor briefly misses a diffuse surface.

---

## 3. Degraded Mode & Fault Handling

If the forward sensor returns a hardware timeout, checksum failure, or $d = 0$ repeatedly:
1. After **3 consecutive failed cycles** ($150\,\text{ms}$), state shifts from current state to `COVERAGE_DEGRADED`.
2. Feedback changes to an intermittent diagnostic chirp (50ms click every 3 seconds) and amber/red status LED.
3. The system **never** displays or broadcasts "Clear Path" during this condition.
