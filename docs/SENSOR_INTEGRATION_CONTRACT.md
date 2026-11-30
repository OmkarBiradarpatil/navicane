# NAVICANE Sensor Integration Contract & Coordinate System

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Physical Coordinate Convention

The coordinate convention is strictly **user-centric** relative to the cane in its nominal, in-hand forward-facing orientation.

```
                         [Z+] Up (Towards Cane Grip)
                           ^
                           |
                           |    [Y+] Forward (Walking Direction)
                           |   /
                           |  /
                           | /
  [X-] User's Left <-------+-------> [X+] User's Right
                          /|
                         / |
                        /  v
                      /  [Z-] Ground (Cane Tip)
                     /
          [Y-] Backward (Towards User Body)
```

### Axes & Angles Definition
1. **+Y (Forward Axis):** Walking direction along the corridor. The primary forward sensor points along +Y with a slight downward inclination of 10° to 15° to capture ground-level trip hazards and waist-high obstacles ahead.
2. **+X (Right Axis):** To the right hand side of the user.
3. **-X (Left Axis):** To the left hand side of the user.
4. **+Z (Vertical Axis):** Upward along the shaft toward the user's hand.
5. **Cane Tilt Angle:** Normal forward angle is typically 35° to 45° relative to vertical when held naturally. The sensor mounting bracket on the cane shaft compensates for this static tilt angle so the primary optical/acoustic beam projects horizontally forward (+Y).

---

## 2. Sensor Suite Specifications & Validated Envelope

### Sensor 1: Primary Forward Obstacle Sensor (Front Beam)
* **Designated ID:** `SENS_FRONT_01`
* **Sensor Type:** Ultrasonic (US-015 / HC-SR04P) or Time-of-Flight (VL53L0X)
* **Mounting Position:** Lower mid-shaft (approx. 40 cm to 60 cm above ground), aligned along +Y forward vector.
* **Beam Cone (Field of View):**
  * Ultrasonic: ~30° total cone (15° half-angle).
  * Optical ToF: ~25° total cone (12.5° half-angle).
* **Usable Dynamic Range:**
  * **Near Hazard Zone:** $0.05\,\text{m} \le d \le 0.60\,\text{m}$ (Immediate physical collision risk; urgent alert).
  * **Mid Awareness Zone:** $0.60\,\text{m} < d \le 1.50\,\text{m}$ (Proximity warning; allows user to adjust stride).
  * **Far Horizon:** $1.50\,\text{m} < d \le 2.00\,\text{m}$ (Informational tracking; low-urgency or silent state update).
  * **Invalid / Out of Range:** $d < 0.05\,\text{m}$ (blind zone) or $d > 2.00\,\text{m}$ or timeout.

### Sensor 2: Lateral Wall Tracking Sensor (Side Beam — Optional Secondary)
* **Designated ID:** `SENS_SIDE_01` (Left: -X or Right: +X)
* **Mounting Position:** Mid-shaft, pointing laterally at 75°–90° relative to +Y.
* **Lateral Wall Distance Band:**
  * Valid wall presence: $0.30\,\text{m} \le d_{\text{lat}} \le 1.20\,\text{m}$.
  * Lost wall threshold: $d_{\text{lat}} > 1.40\,\text{m}$ or consecutive sensor timeouts.

---

## 3. Data Integrity & Validation Pipeline

Every raw reading must pass through the validation filter before feeding into the decision engine:

```
[Raw Sample] 
     │
     ▼
[Range & Timeout Sanity Check] ──(Out of bounds / timeout)──► [Flag SENSOR_INVALID]
     │ (Valid numeric reading)
     ▼
[Spike & Dropout Rejection Filter]
     │ (Rejects single-frame anomaly)
     ▼
[Moving Median Filter (Window N=3)]
     │ (Suppresses acoustic multipath jitter)
     ▼
[Validated Observation Stream]
```

### Validation Invariants
1. **Never Assume Clear on Timeout:** A sensor timeout or out-of-range condition does **not** signify a "clear corridor". It is tagged as `UNKNOWN_COVERAGE` or `DEGRADED_STATE`.
2. **Acoustic Absorption:** Soft clothing or angled smooth surfaces can deflect ultrasound. If readings suddenly jump from $0.5\,\text{m}$ to $\infty$ within $50\,\text{ms}$, the system holds the previous warning state for a minimum hysteresis time of $300\,\text{ms}$ before downgrading.
3. **No Pedestrian Classification Claim:** Distance measurements indicate physical surface presence. The system **must never label an obstacle as a person or pedestrian** without validated biometric/thermal or optical classification sensors.
