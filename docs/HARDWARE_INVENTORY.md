# NAVICANE Hardware Inventory & Electrical Pin Contract

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Baseline Specification & Engineering Agreement

---

## 1. Hardware Inventory Table

| Component | Target Spec / Model | Electrical Interface & Power | Usable Range / FoV / Semantics | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Microcontroller** | ESP32-WROOM-32D (Dual Core 240 MHz, 4MB Flash, 520KB SRAM) | 3.3V DC (ULDO regulated from Li-Ion 3.7V / 5V rail). Peak current: 260–380 mA (Wi-Fi/BLE TX). | FreeRTOS / ESP-IDF v5+ or Arduino-ESP32 framework. | **UNCONFIRMED Board Variant** (Module baseline selected) |
| **Front Obstacle Sensor** | Ultrasonic (US-015 / HC-SR04P 3.3V compatible) or Time-of-Flight (VL53L0X I2C) | GPIO Trigger/Echo (3.3V logic) or I2C (SDA/SCL, 3.3V). Power: 5V or 3.3V depending on module. | 0.05 m to 2.0 m usable. Ultrasonic: ~30° cone. ToF: ~25° cone. | **UNCONFIRMED Sensor Model & Mount** |
| **Side Wall Sensor (Left/Right)** | Optional secondary US-015 or VL53L0X mounted laterally at 45°–90° offset | Dedicated GPIO / secondary I2C address (XSHUT control). 3.3V logic. | Usable lateral sensing band: 0.2 m to 1.5 m. | **UNCONFIRMED Physical Presence** |
| **SOS Emergency Button** | Momentary tactile push button (normally open, with protective tactile bezel) | Active-Low, internal or external 10k pull-up to 3.3V, hardware RC filter (100nF). | Long-press (>1.5s) triggers SOS. Short tap (<0.5s) ignored or triggers status. | **UNCONFIRMED Tactile Part** |
| **Assistant / Action Button** | Momentary tactile push button (distinct tactile texture from SOS) | Active-Low, external 10k pull-up to 3.3V mandatory (GPI 34 has no internal pull-up). | Short-press (200ms–800ms) triggers assistant BLE event. | **UNCONFIRMED Tactile Part** |
| **Haptic Feedback Actuator** | 3V Coin ERM Vibration Motor (1027 or 0834) with NPN/MOSFET driver & flyback diode | PWM / GPIO drive via logic-level N-MOSFET (AO3400A / IRLML2502) or S8050 NPN. | High-priority haptic pulse patterns (tactile feedback to cane handle). | **UNCONFIRMED Motor Model** |
| **Acoustic Feedback Actuator** | Active or Passive Piezo Buzzer with transistor driver circuit | GPIO / PWM (LEDC peripheral, 2.7 kHz resonant frequency). Driver required (draws >20mA). | Audible alarm bursts for obstacle proximity and SOS confirmation. | **UNCONFIRMED Active vs Passive** |
| **Status Indicator** | Dual-color or addressable WS2812B / RGB LED (Current-limited resistors) | 3.3V GPIO drive via current-limiting resistor (220Ω). | Blue (BLE connected), Amber (degraded/fault), Red (SOS active), Green (healthy). | **UNCONFIRMED Physical LED Type** |
| **Power Management** | 18650 Li-Ion Cell (3.7V nominal, 2600mAh) + TP4056 USB-C charging module + DW01A protection | Regulated to 3.3V via Ultra-Low-Dropout (ULDO) regulator (AP2112K-3.3 or ME6211). **AMS1117-3.3 is prohibited.** | Runtime target: >12 hours continuous active obstacle scanning and BLE beaconing. | **UNCONFIRMED Cell & LDO Model** |
| **Battery Voltage Sensing** | Resistor Voltage Divider (2x 100kΩ / 1% tolerance) + 100nF ceramic capacitor to GND | 0–4.2V battery scaled to 0–2.1V (safe within ESP32 ADC 0–3.3V range). | ADC1 only (ADC2 conflicts with Wi-Fi). Non-linear curve calibrated in firmware. | **UNCONFIRMED Divider Values on Cane** |
| **Onboard GPS** | None physically fitted on base cane prototype (uses paired phone GPS) | Phone location via Android / iOS companion app. | Horizontal accuracy provided by mobile OS GNSS / Wi-Fi trilateration. | **Confirmed Phone-Assisted** |

---

## 2. GPIO Pin Assignment Contract (ESP32-WROOM-32)

> [!CAUTION]
> Strapping pins (GPIO 0, 2, 12, 15) must not be pulled high or low inappropriately at boot time. ADC2 pins (GPIO 0, 2, 4, 12, 13, 14, 15, 25, 26, 27) cannot be used for analog reads when Wi-Fi is active.

| GPIO Pin | Function / Component | Direction | Active State | Electrical Characteristics / Circuit Notes | Boot Strapping Risk |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GPIO 21** | I2C SDA (VL53L0X ToF / Peripherals) | Bidirectional | High-Z | 4.7kΩ pull-up to 3.3V. Standard ESP32 I2C bus. | None |
| **GPIO 22** | I2C SCL (VL53L0X ToF / Peripherals) | Output | High-Z | 4.7kΩ pull-up to 3.3V. Standard ESP32 I2C bus. | None |
| **GPIO 27** | Ultrasonic Trigger (US-015 / HC-SR04P) | Output | Active-High | 10µs pulse output to sensor trigger pin. Replaces GPIO 5 to prevent strapping conflict. | None (Non-strapping pin) |
| **GPIO 18** | Ultrasonic Echo (US-015 / HC-SR04P) | Input | Active-High | **Must be 3.3V logic.** If 5V HC-SR04 is used, a 1kΩ/2kΩ voltage divider is mandatory! | None |
| **GPIO 25** | Vibration Motor Driver (MOSFET Gate) | Output | Active-High | Drives gate of logic-level N-MOSFET (AO3400A). 10kΩ gate pull-down + flyback diode mandatory. | None |
| **GPIO 26** | Buzzer (Piezo Transistor Driver) | Output (PWM) | Active-High | Drives base of NPN transistor. PWM frequency 2.7 kHz generated via LEDC timer. | None |
| **GPIO 19** | Status LED (Red / SOS) | Output | Active-High | Current-limited by 220Ω resistor. Max 12 mA. | None |
| **GPIO 23** | Status LED (Green / Health) | Output | Active-High | Current-limited by 220Ω resistor. Max 12 mA. | None |
| **GPIO 32** | Battery ADC Voltage Sense | Input (Analog) | Analog | Voltage divider: Battery (+) -> 100k -> GPIO 32 -> 100k -> GND + 100nF filter cap. ADC1 Ch4. | None (ADC1 only, Wi-Fi safe) |
| **GPIO 33** | SOS Push Button | Input | Active-Low | Pulled up to 3.3V via 10kΩ resistor + 100nF debounce capacitor to GND. | None |
| **GPIO 34** | Assistant Push Button | Input | Active-Low | Input-only pad (no internal pull-up in silicon). **External 10kΩ pull-up to 3.3V is mandatory.** | Input only |

---

## 3. Power Architecture & Electrical Safety

```
[18650 Li-Ion 3.7V] ---> [TP4056 Charger + DW01A Protection]
                                |
                                v
               +-----------------------------------+
               | Ultra-Low-Dropout Regulator       |
               | (AP2112K-3.3 / ME6211 / RT9193)   |
               | Vin: 3.2V–4.2V  --> Vout: 3.3V    |
               | Vdrop < 250mV @ 500mA             |
               +-----------------+-----------------+
                                 |
        +------------------------+------------------------+
        |                        |                        |
        v                        v                        v
  [ESP32 3.3V Rail]       [Sensors Rail]           [Actuator Rail]
  - Peak: ~260 mA         - Ultrasonic/ToF: ~35mA  - Vibration: ~80mA (via MOSFET)
  - Avg:  ~60 mA (BLE)    - 3.3V Clean Rail        - Buzzer: ~25mA (via Transistor)
```

1. **Actuator Isolation:** Motor inductive spikes are isolated from the ESP32 3.3V rail using an inline flyback diode (1N4148) and an electrolytic decoupling capacitor (47µF) on the battery side of the driver.
2. **Brownout Prevention:** Brownout detector in ESP32 must be calibrated to 2.43V. If battery dips below 3.2V, firmware transitions into low-power warning mode.
3. **No Direct Load On GPIOs:** No actuator consumes more than 1 mA from an ESP32 GPIO pin (all driven via MOSFET gates / transistor bases).
