# NAVICANE — Authoritative Hardware Team Handover

**Release Baseline:** `main` (Software Integration Complete; Physical Hardware Validation Pending)  
**Safety Status:** **CONDITIONAL GO — Hardware preparation may proceed, but physical power-up and flashing are BLOCKED until the approved GPIO table and electrical safety checks are signed off.**  
**Firmware Safety Flag:** `hardwareVerified = false` (must remain `false` until physical sign-off)

---

## A. Project & System Overview

NAVICANE splits responsibilities cleanly between edge hardware and mobile/cloud software:
- **Hardware / Firmware Responsibilities (ESP32):** Sequential 4-channel ultrasonic ranging (`F`, `L`, `R`, `D`), median filtering, local obstacle/drop-off hazard detection, local haptic/buzzer/LED alerts, debounced physical SOS (1.5s long-press) and Assistant buttons, servo pan scanning, and BLE GATT v1 (`FE60`–`FE65`) notification emission. **All local obstacle detection and feedback must operate independently of phone, BLE, internet, or backend availability.**
- **Software Responsibilities (Mobile / Web / Backend):** BLE Central connection, sequence deduplication, disk-backed offline SOS queueing (Android), live phone/browser GPS acquisition, FastAPI + PostgreSQL persistence, 10-minute location-sharing scheduler, and `@NavicaneCareBot` Telegram caregiver notifications.

---

## B. Hardware Inventory (BOM & Verification Status)

| Item | Component | Specification | Qty | Operating Voltage | Interface / Signal | Driver / Protection Required | Mandatory | Model Verified |
| :---: | :--- | :--- | :---: | :---: | :--- | :--- | :---: | :---: |
| **1** | Microcontroller | ESP32 DevKit (WROOM-32D 38-pin candidate) | 1 | $+3.3\,\text{V}$ / $+5\,\text{V}$ USB | $3.3\,\text{V}$ LVTTL GPIO | Never apply $>3.6\,\text{V}$ to any GPIO | Yes | **UNCONFIRMED** |
| **2** | Ultrasonic Sensors | HC-SR04 ($5\,\text{V}$) or HC-SR04P ($3.3\,\text{V}$) | 4 | $+5.0\,\text{V}$ (HC-SR04) | `TRIG` ($3.3\,\text{V}$), `ECHO` (**$5\,\text{V}$**) | **$1\,\text{k}\Omega / 2\,\text{k}\Omega$ divider** on every $5\,\text{V}$ `ECHO` | Yes | **UNCONFIRMED** |
| **3** | Pan Actuator | TowerPro SG90 Micro-Servo (9g) | 1 | $+4.8\text{--}6.0\,\text{V}$ | $3.3\,\text{V}$ PWM ($50\,\text{Hz}$) | External $+5\,\text{V}$ rail + $100\,\mu\text{F}$ cap + common GND | Optional | **UNCONFIRMED** |
| **4** | Haptic Actuator | 1027 ERM Coin Vibration Motor | 1 | $+3.3\text{--}5.0\,\text{V}$ | $3.3\,\text{V}$ PWM | Logic-level N-MOSFET / NPN + flyback diode | Yes | **UNCONFIRMED** |
| **5** | Acoustic Actuator | Active or Passive Piezo Buzzer | 1 | $+3.3\text{--}5.0\,\text{V}$ | $3.3\,\text{V}$ GPIO / LEDC | Transistor driver if $>20\,\text{mA}$ | Yes | **UNCONFIRMED** |
| **6** | Status Indicator | Onboard LED (`GPIO 2`) or External RGB LED | 1 | $+3.3\,\text{V}$ | $3.3\,\text{V}$ GPIO | $220\,\Omega$ series resistors if external | Yes | **UNCONFIRMED** |
| **7** | SOS & Assist Buttons | Momentary Tactile Push Buttons | 2 | $+3.3\,\text{V}$ | Active-Low Input | **External $10\,\text{k}\Omega$ pull-up** on `GPIO 34/35` | Yes | **UNCONFIRMED** |
| **8** | Power Supply | 18650 Li-ion + TP4056 + $5\,\text{V}$ Boost | 1 | $3.7\,\text{V} \to 5.0\,\text{V}$ | Power Rail | Common GND between boost, ESP32, and servo | Yes | **UNCONFIRMED** |

---

## C. ESP32 Board Identification (Action Required)

The hardware team must confirm the exact physical board variant before approving GPIOs:
- **ESP32-WROOM-32D (38-pin DevKit V1):** `GPIO 16` and `GPIO 17` are general-purpose GPIOs.
- **ESP32-WROVER (PSRAM variants):** `GPIO 16` and `GPIO 17` are reserved for internal PSRAM and **must not** be wired.
- **Boot-Strapping Pins (`GPIO 0, 2, 5, 12, 15`):** **Never use `GPIO 12` (`MTDI`)** for inputs that may be pulled HIGH at boot (sets flash voltage to $1.8\,\text{V}$ and bricks boot).

---

## D. Frozen BLE GATT v1 Contract (`0000FE60-6E61-7669-6361-6E6500000000`)

All firmware encoders (`telemetry_protocol.h`), Android (`BleTypes.kt`), iOS (`TelemetryProtocol.swift`), Web (`telemetryProtocol.js`), and FastAPI (`adapter.py`) enforce **UTF-8 JSON, Protocol Version `1`, Max Payload `256` bytes, Negotiated ATT MTU `247` bytes**:

| Characteristic | UUID | Properties | Direction | Payload & Semantics |
| :--- | :--- | :--- | :--- | :--- |
| **SENSOR_TELEMETRY** | `0000FE61-6E61-7669-6361-6E6500000000` | `READ \| NOTIFY` | ESP32 $\to$ Client | `{"v":1,"type":"SENSOR_TELEMETRY","seq":42,"ts":1050,"s":[{"id":"F","cm":115,"q":"OK","h":"OK","t":1000},...]}`<br>Invalid/timeout/OOR channels **must send `cm:null`** (never `0`). **Never triggers SOS.** |
| **DEVICE_CONTROL** | `0000FE62-6E61-7669-6361-6E6500000000` | `WRITE \| WRITE_NR` | Client $\to$ ESP32 | Validated control commands. |
| **DEVICE_STATUS** | `0000FE63-6E61-7669-6361-6E6500000000` | `READ \| NOTIFY` | ESP32 $\to$ Client | `{"v":1,"type":"DEVICE_STATUS","seq":10,"ts":2000,"ok":4,"deg":0,"fw":"0.4.0-arduino"}` |
| **SOS_EVENT** | `0000FE64-6E61-7669-6361-6E6500000000` | `READ \| NOTIFY` | ESP32 $\to$ Client | `{"v":1,"type":"SOS_EVENT","seq":101,"ts":5000,"eventId":"..."}` (1.5s long press). Routed exclusively to `POST /api/v1/sos`. |
| **BUTTON_EVENT** | `0000FE65-6E61-7669-6361-6E6500000000` | `READ \| NOTIFY` | ESP32 $\to$ Client | Short-press / Assistant button feedback. |

**Protocol Rules:**
- `seq` is monotonic unsigned integer; receivers discard `seq <= last_seen_seq`.
- `ts` is ESP32 `millis()` since boot.
- Encoders return `false` and suppress transmission rather than truncating JSON beyond 256 bytes.

---

## E. GPIO Reconciliation Table (`PENDING HARDWARE APPROVAL`)

> [!WARNING]
> The values below are **CANDIDATE** assignments from `firmware/include/navicane/config/hardware_profile.h` and `NAVICANE_ESP32_FIRMWARE.ino`. Legacy documentation contained conflicting assignments (`GPIO 5/18`, `17/19`, `23/22`, `21`, `34`). **Do not wire or flash until the Hardware Lead signs off.**

| Signal | Firmware Candidate (`hardware_profile.h` / `.ino`) | Legacy Doc Conflict | Electrical Constraint | Approval Status |
| :--- | :---: | :---: | :--- | :--- |
| **Left Ultrasonic (TRIG / ECHO)** | `GPIO 13` / `GPIO 14` | `17 / 19`, `27 / 12` | `ECHO` requires $5\text{V} \to 3.3\text{V}$ divider | **PENDING HARDWARE APPROVAL** |
| **Front Ultrasonic (TRIG / ECHO)** | `GPIO 26` / `GPIO 27` | `5 / 18`, `27 / 14` | `ECHO` requires $5\text{V} \to 3.3\text{V}$ divider | **PENDING HARDWARE APPROVAL** |
| **Right Ultrasonic (TRIG / ECHO)** | `GPIO 32` / `GPIO 33` | `23 / 22`, `25 / 26` | `ECHO` requires $5\text{V} \to 3.3\text{V}$ divider | **PENDING HARDWARE APPROVAL** |
| **Downward Ultrasonic (TRIG / ECHO)** | `GPIO 23` / `GPIO 19` | `32 / 33` | `ECHO` requires $5\text{V} \to 3.3\text{V}$ divider | **PENDING HARDWARE APPROVAL** |
| **Pan Servo PWM** | `GPIO 18` | `13`, `21` | External $+5\,\text{V}$ supply + common GND | **PENDING HARDWARE APPROVAL** |
| **Emergency SOS Button** | `255` (Candidate: `GPIO 35`) | `34`, `35` | Input-only: **External $10\,\text{k}\Omega$ pull-up** | **PENDING HARDWARE APPROVAL** |
| **Assistant Button** | `255` (Candidate: `GPIO 34`) | Unspecified | Input-only: **External $10\,\text{k}\Omega$ pull-up** | **PENDING HARDWARE APPROVAL** |
| **Haptic Vibration Driver** | `255` (Candidate: `GPIO 25`) | `4` | Transistor/MOSFET driver + flyback diode | **PENDING HARDWARE APPROVAL** |
| **Active Buzzer Driver** | `255` (Candidate: `GPIO 4`) | `2` | Transistor/MOSFET driver if $>20\,\text{mA}$ | **PENDING HARDWARE APPROVAL** |
| **Status LED** | `GPIO 2` (Onboard LED) | External RGB | Do not pull HIGH externally during boot | **PENDING HARDWARE APPROVAL** |

---

## F. Electrical Safety & Mandatory Bench Checks

1. **HC-SR04 Echo Voltage Protection:** Measure unloaded divider output ($V_{\text{out}} = 5.0 \times \frac{2\text{k}}{1\text{k}+2\text{k}} \le 3.33\,\text{V}$) before connecting to ESP32.
2. **GPIO 34/35 Pull-Ups:** Verify $+3.3\,\text{V}$ idle and $0\,\text{V}$ pressed on SOS and Assistant pins via $10\,\text{k}\Omega$ external pull-ups.
3. **Servo Power Isolation:** Power SG90 from external $+5\,\text{V}$ rail with $100\,\mu\text{F}$ decoupling cap and common `GND` to ESP32.
4. **Inductive Loads:** Never drive haptic motors directly from ESP32 GPIO; verify MOSFET/NPN gate resistor and flyback diode.

---

## G. Staged Assembly & Validation Procedure

1. Confirm exact ESP32 board variant (WROOM-32D vs WROVER).
2. Confirm exact sensor, buzzer, motor, and battery models.
3. Review final schematic and reconcile GPIO table.
4. Prepare $+5\,\text{V}$ / $+3.3\,\text{V}$ power distribution and common `GND`.
5. Install Echo voltage dividers and button pull-ups.
6. Perform unpowered continuity and resistance checks with a multimeter.
7. Obtain **Hardware Lead Sign-Off** (Section I).
8. Only then apply controlled power and verify rail voltages ($3.3\,\text{V}$, $5.0\,\text{V}$).
9. Update `hardware_profile.h`, set `hardwareVerified = true`, build with `pio run -e esp32dev`, and flash.
10. Validate sensors individually $\to$ local haptic/audio feedback $\to$ BLE `FE60`–`FE65` $\to$ Android/iOS $\to$ controlled SOS.

---

## H. Hardware Validation Checklist

| Test ID | Component | Precondition | Expected Result | Actual Result | Evidence | Status | Tester | Date |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **HW-01** | Power Rails & GND | Unpowered continuity check | No $5\text{V}$–$3.3\text{V}$ or `GND` shorts | — | — | `PENDING` | — | — |
| **HW-02** | Echo Dividers ($\times 4$) | $5\,\text{V}$ test pulse | Output $\le 3.35\,\text{V}$ at ESP32 pin | — | — | `PENDING` | — | — |
| **HW-03** | SOS & Assist Pull-Ups | $3.3\,\text{V}$ rail active | $3.3\,\text{V}$ idle, $0\,\text{V}$ pressed | — | — | `PENDING` | — | — |
| **HW-04** | 4x Ultrasonic Ranging | Firmware flashed | Accurate `cm` (`OK`) and `null` (`OOR`/`TO`) | — | — | `PENDING` | — | — |
| **HW-05** | BLE GATT `FE60`–`FE65` | Phone paired | Telemetry `FE61` + SOS `FE64` received | — | — | `PENDING` | — | — |

---

## I. Hardware Acceptance & Sign-Off

| Field | Value |
| :--- | :--- |
| **Hardware Lead Name** | ________________________ |
| **Confirmed ESP32 Board Model** | ________________________ |
| **Firmware Commit Hash** | ________________________ |
| **Approved GPIO Table Version** | ________________________ |
| **Electrical Schematic Version** | ________________________ |
| **Power & Divider Multimeter Verified** | `[ ] YES` / `[ ] NO` |
| **BLE & Sensor Bench Verified** | `[ ] YES` / `[ ] NO` |
| **Sign-Off Date & Signature** | ________________________ |

---

## J. Known Hardware Blockers

1. **GPIO Pinout Conflict (`DEF-P0-01`):** `hardware_profile.h` vs legacy assembly docs must be reconciled.
2. **Echo Level Shifting (`DEF-P0-02`):** Mandatory $1\,\text{k}\Omega / 2\,\text{k}\Omega$ dividers on all 4 `ECHO` lines.
3. **External Button Pull-Ups (`DEF-P0-03`):** Mandatory $10\,\text{k}\Omega$ pull-ups on `GPIO 34/35`.
4. **Unconfirmed Component Models:** Exact ESP32 module, ultrasonic model ($5\,\text{V}$ vs $3.3\,\text{V}$), buzzer type, and motor driver part numbers require physical confirmation.
