# NAVICANE Alert & Vibration Protocol

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Alert Priority Hierarchy

When multiple events or hazards occur concurrently, the **Alert Manager** arbitrates strictly by priority:

```
  PRIORITY 1: PHYSICAL SOS EMERGENCY (Overrides all other feedback)
      ▼
  PRIORITY 2: CRITICAL IMMINENT OBSTACLE (< 0.60 m)
      ▼
  PRIORITY 3: PROXIMITY EARLY WARNING (0.60 m – 1.50 m)
      ▼
  PRIORITY 4: WALL-END TRANSITION CUE
      ▼
  PRIORITY 5: BUTTON TACTILE ACKNOWLEDGEMENT / STATUS CHIRP
      ▼
  PRIORITY 6: DEGRADED SENSOR WARNING
```

---

## 2. Pattern Definition Table

| Priority | Event Name | Buzzer Behavior | Vibration Motor Pattern | Visual LED | Override & Timeout Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P1** | **SOS Activated** | Continuous high-intensity siren ( alternating 2.4 kHz / 3.0 kHz, 100ms cycles ) | Rapid pulsed burst: 150ms ON / 100ms OFF continuous | Flashing Red (5 Hz) | **Non-preemptible.** Runs until SOS cancelled or acknowledged by phone. |
| **P2** | **Hazard Critical ($<0.6\,\text{m}$)** | Fast sharp beeps (100ms ON / 100ms OFF, 2.7 kHz) | Solid 100% duty vibration | Solid Red | Overrides P3–P6. Stops immediately when obstacle departs ($>0.65\,\text{m}$). |
| **P3** | **Hazard Warning ($0.6$–$1.5\,\text{m}$)** | Soft intermittent click (optional / muted in quiet mode) | Rhythmic pulses: 200ms ON / 300ms OFF | Solid Amber / Yellow | Preempted immediately by P1 and P2. |
| **P4** | **Wall-End Transition** | Silent | Double-tap cue: [80ms ON - 60ms OFF - 80ms ON] | Flash Amber once | Non-repeating one-shot pattern. |
| **P5** | **Button Feedback** | Single 40ms confirmation click | Single crisp 50ms tactile pulse | Flash Green once | One-shot. Confirms physical button depression. |
| **P6** | **Sensor Fault / Low Battery** | Faint periodic chirp every 10s | Periodic triple-flicker: [30ms ON / 30ms OFF x3] every 10s | Slow Pulsing Amber (1 Hz) | Background warning. Mutes during P1–P4. |

---

## 3. Button Press Timing Semantics

### SOS Button (Tactile Raised Bezel)
* **Debounce Window:** $40\,\text{ms}$ hardware RC + FreeRTOS timer.
* **Short Press ($< 1500\,\text{ms}$):** Ignored for SOS to prevent accidental bumps. Emits soft battery status chirp.
* **Long Press ($\ge 1500\,\text{ms}$):** Latches SOS state. Emits immediate local P1 alert and sends authenticated BLE `SOS_PRESSED` event.

### Assistant Button (Flat / Concave Profile)
* **Debounce Window:** $40\,\text{ms}$.
* **Short Tap ($200\,\text{ms} \le t < 1200\,\text{ms}$):** Emits P5 tactile click and sends `ASSISTANT_PRESSED` BLE event.
* **Long Press ($> 3000\,\text{ms}$):** BLE pairing reset / re-advertising mode.
