# NAVICANE — Hardware Assembly & Electrical Safety Guide

> [!CAUTION]
> **DRAFT — PHYSICAL WIRING VERIFICATION REQUIRED**  
> Prior to assembling, wiring, or applying power to physical hardware, Developer A must reconcile the critical pinout contradictions between `docs/HARDWARE_INVENTORY.md` and `firmware/include/navicane/config/hardware_profile.h`.  
> Applying power without verified level shifters on ultrasonic echo lines risks **permanent electrical destruction** of the ESP32 microcontroller.

---

## 1. Verified Bill of Materials (BOM)

| Item | Component | Specification | Quantity | Operating Voltage | Logic Level |
| :---: | :--- | :--- | :---: | :---: | :---: |
| **1** | Microcontroller | ESP32-WROOM-32D (38-pin DevKit V1) | 1 | $+3.3\,\text{V}$ / $+5\,\text{V}$ USB | $3.3\,\text{V}$ LVTTL |
| **2** | Ultrasonic Sensors | HC-SR04 Ultrasonic Distance Transducers | 4 | $+5.0\,\text{V}$ | $5.0\,\text{V}$ TTL Echo |
| **3** | Scanning Actuator | TowerPro SG90 Micro-Servo (9g) | 1 | $+4.8\text{--}6.0\,\text{V}$ | $3.3\text{--}5.0\,\text{V}$ PWM |
| **4** | Audio Buzzer | Active Piezo Buzzer ($5\,\text{V}$) | 1 | $+3.3\text{--}5.0\,\text{V}$ | $3.3\,\text{V}$ GPIO |
| **5** | Haptic Motor | 1027 ERM Coin Vibration Motor with MOSFET driver | 1 | $+3.3\text{--}5.0\,\text{V}$ | $3.3\,\text{V}$ PWM |
| **6** | Status Indicator | Common Cathode RGB LED | 1 | $+3.3\,\text{V}$ (via $220\,\Omega$ res) | $3.3\,\text{V}$ GPIO |
| **7** | Emergency Button | Red Momentary Tactile Push Button ($12\,\text{mm}$) | 1 | — | Active-Low |
| **8** | Power Supply | 18650 Li-ion Cell ($3.7\,\text{V}$, $2600\,\text{mAh}$) | 1 | $3.0\text{--}4.2\,\text{V}$ | — |
| **9** | Charger / Step-Up | TP4056 USB-C Charger + Boost Converter ($5\,\text{V}$) | 1 | $+5.0\,\text{V}$ Output | — |
| **10**| Resistors | $1.0\,\text{k}\Omega$ & $2.0\,\text{k}\Omega$ (for echo dividers) | 4 pairs | — | — |
| **11**| Pull-up Resistor | $10.0\,\text{k}\Omega$ (for SOS button GPIO 34/35) | 1 | — | — |
| **12**| Decoupling Cap | $100\,\mu\text{F}$ Electrolytic Capacitor ($16\,\text{V}$) | 1 | — | — |

---

## 2. GPIO Pinout Reconciliation & Electrical Mapping

The table below documents the discrepancies that must be physically verified and harmonized before flashing:

| Subsystem Channel | `HARDWARE_INVENTORY.md` Pin | `hardware_profile.h` Pin | Recommended Verified Pin | Action Required |
| :--- | :---: | :---: | :---: | :--- |
| **Forward Trigger** | GPIO 5 | GPIO 27 | **GPIO 5** | Verify breadboard trace |
| **Forward Echo** | GPIO 18 | GPIO 14 | **GPIO 18** (via divider) | Insert $1\,\text{k}\Omega/2\,\text{k}\Omega$ divider |
| **Left Trigger** | GPIO 17 | GPIO 27 *(Conflict!)* | **GPIO 17** | Separate from forward trigger |
| **Left Echo** | GPIO 19 | GPIO 12 | **GPIO 19** (via divider) | Insert $1\,\text{k}\Omega/2\,\text{k}\Omega$ divider |
| **Right Trigger** | GPIO 23 | GPIO 25 | **GPIO 23** | Verify breadboard trace |
| **Right Echo** | GPIO 22 | GPIO 26 | **GPIO 22** (via divider) | Insert $1\,\text{k}\Omega/2\,\text{k}\Omega$ divider |
| **Downward Trigger** | GPIO 32 | GPIO 32 | **GPIO 32** | Pin match verified |
| **Downward Echo** | GPIO 33 | GPIO 33 | **GPIO 33** (via divider) | Insert $1\,\text{k}\Omega/2\,\text{k}\Omega$ divider |
| **Servo Pan PWM** | GPIO 13 | GPIO 21 | **GPIO 13** | Isolate from $3.3\,\text{V}$ rail |
| **Emergency Button** | GPIO 34 | GPIO 35 | **GPIO 34** | **Requires external $10\,\text{k}\Omega$ pull-up** |
| **Haptic Vibration** | GPIO 4 | GPIO 4 | **GPIO 4** | Pin match verified |
| **Active Buzzer** | GPIO 2 | GPIO 2 | **GPIO 2** | Pin match verified |

---

## 3. Critical Electrical Schematics & Level Shifting

### 3.1 HC-SR04 Echo Voltage Divider ($5\,\text{V} \to 3.33\,\text{V}$)
Each HC-SR04 Echo pin outputs $+5\,\text{V}$ TTL pulses. Connecting this directly to the ESP32 input pad will exceed the maximum absolute rating ($3.6\,\text{V}$) and destroy the GPIO pad.

Wire the voltage divider as follows on all 4 Echo lines:
```
HC-SR04 Echo Out (5V) ────[ 1.0 kΩ ]────┬────> To ESP32 Echo GPIO (3.33V)
                                        │
                                   [ 2.0 kΩ ]
                                        │
                                       GND
```
$$V_{\text{out}} = 5.0\,\text{V} \times \frac{2000\,\Omega}{1000\,\Omega + 2000\,\Omega} = 3.333\,\text{V}$$

### 3.2 Emergency Button Circuit (Input-Only GPIO 34 / 35)
ESP32 pins 34, 35, 36, and 39 are input-only pads and have **no internal pull-up or pull-down resistors**.
```
+3.3V Rail ────[ 10 kΩ Pull-up ]────┬────> To ESP32 GPIO 34 (Normally HIGH)
                                    │
                              [ SOS Button ]
                                    │
                                   GND (Press brings LOW)
```

### 3.3 Servo Motor Power Rail Decoupling
The SG90 servo draws peak surge currents up to $500\,\text{mA}$ during position transitions.
- Connect SG90 `VCC` directly to the $+5\,\text{V}$ Boost Converter output.
- Place a $100\,\mu\text{F}$ electrolytic capacitor across $+5\,\text{V}$ and `GND` near the servo connector.
- Connect ESP32 `GND` and Boost Converter `GND` together to maintain a **common ground reference**.

---

## 4. Mechanical Mounting & Sensor Alignment

```
               [ Ergonomic Grip ]
               [ SOS Button (Thumb) ]
                     │
       ┌─────────────┴─────────────┐
       │   [ESP32 MCU Enclosure]   │
       └─────────────┬─────────────┘
                     │
         [ Forward Facing Sensor ] ───> 0° Horizontal Heading
                     │
 [ Left Sensor: 45° ]│[ Right Sensor: 45° ]
                     │
         [ Downward Sensor: 30° ] ───> Angled to ground (1.0m focus)
                     │
                     │
                     ▼ Cane Tip
```

1. **Forward Sensor:** Aimed horizontally straight ahead.
2. **Left/Right Lateral Sensors:** Angled at $45^\circ$ outward to detect doorways and approaching walls.
3. **Downward Sensor:** Angled downward at $30^\circ$ relative to the cane shaft, calibrated for a baseline ground echo of $95\text{--}110\,\text{cm}$.

---

## 5. Firmware Flashing Procedure (PlatformIO)

```bash
# 1. Connect ESP32 to PC via USB data cable
# 2. Navigate to firmware directory
cd firmware

# 3. Build firmware binary
pio run -e esp32dev

# 4. Flash to board (replace COM port with your port, e.g., COM3 or /dev/ttyUSB0)
pio run -e esp32dev --target upload --upload-port COM3

# 5. Monitor serial diagnostics at 115200 baud
pio device monitor -b 115200
```
Expected output on serial monitor:
```text
[INIT] NAVICANE Firmware v1.0.0 booting...
[INIT] Sensors: F=OK, L=OK, R=OK, D=OK
[BLE] Advertising as 'Navicane-Cane'...
[READY] Scheduler cycle running at 50ms interval.
```
