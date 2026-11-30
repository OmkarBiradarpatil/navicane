<div align="center">

<img src="public/brand/navicane-banner.svg" alt="NAVICANE Banner" width="100%" />

<h3>Assistive Smart-Cane &amp; Connected Emergency Response Ecosystem</h3>

<p>
  <strong>Offline-first ESP32 obstacle &amp; wall intelligence paired with BLE GATT telemetry, native Android/iOS companion apps, and an installable React/Vite emergency PWA.</strong>
</p>

<p>
  <img src="https://img.shields.io/badge/Hardware-ESP32%20Dev%20Module-0d3b26?style=for-the-badge&logo=espressif&logoColor=white" alt="ESP32 Dev Module" />
  <img src="https://img.shields.io/badge/BLE%20Protocol-GATT%20v1%20(FE60)-16a34a?style=for-the-badge&logo=bluetooth&logoColor=white" alt="BLE GATT v1" />
  <img src="https://img.shields.io/badge/Web%20PWA-React%2018%20%2B%20Vite%205-2563eb?style=for-the-badge&logo=react&logoColor=white" alt="React 18 + Vite 5" />
  <img src="https://img.shields.io/badge/Android-Kotlin%20%2B%20Compose-15803d?style=for-the-badge&logo=android&logoColor=white" alt="Android Kotlin" />
  <img src="https://img.shields.io/badge/iOS-Swift%20%2B%20CoreBluetooth-334155?style=for-the-badge&logo=apple&logoColor=white" alt="iOS Swift" />
  <img src="https://img.shields.io/badge/License-MIT-475569?style=for-the-badge" alt="MIT License" />
</p>

<p>
  <a href="#system-architecture">Architecture</a> •
  <a href="#implementation--verification-matrix">Phase Status</a> •
  <a href="#ble-gatt-protocol-v1">BLE Protocol</a> •
  <a href="#hardware--arduino-ide-quickstart">ESP32 &amp; Arduino</a> •
  <a href="#quickstart--verification-commands">Quickstart</a> •
  <a href="#governance--engineering-documentation">Documentation</a>
</p>

</div>

---

## Executive Overview

**NAVICANE** is a modular assistive-technology prototype engineered around two strict architectural guarantees:

1. **Pillar A — Autonomous Local Smart-Cane Intelligence (ESP32):**  
   Four-channel ultrasonic acquisition (`FRONT`, `LEFT`, `RIGHT`, `DOWNWARD`), median filtering, hysteresis-stabilized obstacle detection, lateral wall-ending detection, and multimodal alert arbitration (buzzer, haptic vibration, status LED) execute **100% locally on the ESP32**. Local safety warnings never depend on a phone, BLE link, internet connection, or cloud service.
2. **Pillar B — Connected Emergency & Companion Ecosystem (BLE + Mobile + Web + Relay):**  
   Physical SOS and assistant button events are strictly isolated from routine sensor telemetry over a versioned **BLE GATT v1** interface (`0000FE60`), consumed uniformly by the **Native Android (Kotlin)** app, **Native iOS (Swift/CoreBluetooth)** app, and **React/Vite Web PWA**, with prototype relay/auth support via **Node.js**.

> [!IMPORTANT]
> **Product Boundary Disclaimer:** NAVICANE is an academic/engineering assistive prototype—not a certified medical device, guide dog, or substitute for professional Orientation & Mobility (O&M) training or emergency services. It does not claim guaranteed collision avoidance or human/pedestrian classification from ultrasonic sensors.

---

## System Architecture

```mermaid
flowchart TB
  subgraph Cane["ESP32 Dev Module (Offline-Safe Local Safety Loop)"]
    Sens["4x Ultrasonic Channels<br/>FRONT • LEFT • RIGHT • DOWNWARD"] --> Sched["Sequential Scheduler<br/>15ms Acoustic Quiet Guard"]
    Sched --> Filter["SensorValidator + MedianFilter&lt;3&gt;"]
    Filter --> Intel["Phase 3 Intelligence<br/>ObstacleDetector • WallTracker • GroundMonitor"]
    Intel --> Engine["EnvironmentDecisionEngine + AlertManager"]
    Btn["Debounced Buttons<br/>SOS (1.5s Hold) • Assistant"] --> Engine
    Engine --> Act["Multimodal Feedback<br/>Buzzer • Vibration • LED • Servo (GPIO 18)"]
    Engine -.->|"Non-blocking JSON Frames"| BLE["BLE GATT Server (MTU 247)<br/>Service FE60 • Chars FE61–FE65"]
  end

  BLE <-->|"Bluetooth LE"| Android["Native Android App<br/>Kotlin • Compose • BluetoothGatt<br/>GPS + Maps/Dialer Handoffs"]
  BLE <-->|"CoreBluetooth"| iOS["Native iOS App<br/>Swift • SwiftUI • CoreLocation<br/>(Xcode Build Pending macOS)"]
  BLE <-->|"Web Bluetooth (Chromium)"| Web["Navicane Web PWA<br/>React 18 • Vite 5<br/>Home • Sensors • Environment • Alerts"]

  Web <-->|"HTTPS / WSS"| Relay["Node.js Prototype Relay (:8787)<br/>Auth • /trigger • /alert • /subscribe"]
  Android -.->|"Phase 6 Target"| Backend["Authoritative Backend &amp; Telegram Bot<br/>(Scheduled in Phases 6–7)"]
```

### Component Authority Matrix

| Layer | Owns | Must Never Own |
| :--- | :--- | :--- |
| **ESP32 Firmware** (`firmware/`) | Sequential sensor sampling, filtering, obstacle/wall state machines, alert priority arbitration, local actuators, BLE GATT server | Telegram bot tokens, cloud credentials, phone GPS, caregiver database |
| **Native Mobile Apps** (`mobile/`) | `BluetoothGatt` / `CoreBluetooth` central, runtime BLE/GPS permissions, phone GPS capture, offline SOS queue, OS dialer/maps handoffs | Real-time local obstacle/wall safety decisions |
| **Web Application** (`src/`) | Live Sensor Monitoring (`#/sensors`), Environment Awareness (`#/environment`), Feedback & Alerts (`#/alerts`), SOS dashboard, Companion App info | Authoritative security enforcement or local cane feedback timing |
| **Prototype Relay** (`relay/`) | Local HTTP/WebSocket SOS trigger broadcast, Resend email dispatch, prototype auth | Production PostgreSQL persistence or 10-minute durable job scheduling (Phase 6) |

---

## Implementation & Verification Matrix

Status labels follow the NAVICANE engineering governance standard—build verification and host tests are strictly separated from physical hardware validation.

| Phase | Scope | Software / Build Status | Verified Evidence | Hardware / Platform Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1 & 1.1** | Repository audit, electrical safety validation & contract freeze | **VERIFIED COMPLETE** | 14 frozen contracts in `docs/`, strapping-pin & ULDO dropout audits | Confirmed board target: **ESP32 Dev Module** |
| **Phase 2A** | Firmware HAL, `MockSensor`, `SensorValidator`, `MedianFilter<3>` | **IMPLEMENTED / TESTED** | `test_phase2a.cpp`: **3/3 PASS** (`g++ -std=c++14 -Wall -Wextra`) | Host simulation verified |
| **Phase 2B** | 4-ch Ultrasonic driver, sequential scheduler, servo, diagnostics | **IMPLEMENTED / TESTED / BUILD VERIFIED** | `test_phase2b.cpp`: **4/4 PASS**; `esp32dev` build **Exit Code 0** | **PENDING HARDWARE** (Echo 5V protection) |
| **Phase 2C** | ESP32 BLE GATT (`FE60`), protocol v1, Web BLE & `#/sensors` UI | **IMPLEMENTED / TESTED / BUILD VERIFIED** | `test_phase2c.cpp`: **3/3 PASS**; `test-ble-telemetry.mjs`: **5/5 PASS** | **PENDING HARDWARE** (Physical BLE pairing) |
| **Phase 3** | Obstacle detector, wall tracker/ending, ground monitor & `#/environment` | **IMPLEMENTED / TESTED / BUILD VERIFIED** | `test_phase3.cpp`: **3/3 PASS**; `esp32dev` + `vite build` **Exit Code 0** | **PENDING HARDWARE** (Physical calibration) |
| **Phase 4** | Alert priority engine, buzzer/vib/LED, buttons & `#/alerts` | **IMPLEMENTED / TESTED / BUILD VERIFIED** | `test_phase4.cpp`: **3/3 PASS**; `esp32dev` + `vite build` **Exit Code 0** | **PENDING HARDWARE** (Driver circuits & buttons) |
| **Phase 5 (Android)** | Native Kotlin + Jetpack Compose + `BluetoothGatt` + GPS | **IMPLEMENTED / TESTED / BUILD VERIFIED** | `gradle testDebugUnitTest assembleDebug`: **4/4 tests**, `app-debug.apk` (`8.8 MB`) | **PENDING HARDWARE** (Physical cane BLE) |
| **Phase 5 (iOS)** | Native Swift + CoreBluetooth + SwiftUI + `CoreLocation` + XCTest | **IMPLEMENTED** | `NavicaneCore`, `NavicaneApp`, `Info.plist`, `TelemetryProtocolTests.swift` | **PENDING MACOS** (Requires macOS/Xcode build) |
| **Arduino Export** | Single-file integrated `.ino` (`NAVICANE_ESP32_FIRMWARE.ino`) | **IMPLEMENTED / BUILD VERIFIED** | `pio ci --board esp32dev`: **Exit Code 0** (`RAM 13.2%`, `Flash 86.0%`) | **PENDING HARDWARE** (`NAVICANE_USE_PHYSICAL_SENSORS=0`) |
| **Phases 6–10** | PostgreSQL backend, durable 10-min scheduler, Telegram bot, field tests | **IN PLANNING** | API & SOS state contracts drafted in `docs/API_CONTRACT.md` | Scheduled next |

---

## BLE GATT Protocol v1

All clients (Web Bluetooth, Android Kotlin, iOS Swift) share one authoritative GATT contract (`0000FE60-6E61-7669-6361-6E6500000000`, negotiated MTU `247`):

| Characteristic | UUID | Properties | Payload / Safety Invariant |
| :--- | :--- | :--- | :--- |
| **`SENSOR_TELEMETRY`** | `0000FE61-...` | `READ \| NOTIFY` | Compact JSON (`v:1`, `type:"SENSOR_TELEMETRY"` or `"ENVIRONMENT_STATE"`, `seq`, `ts`). Invalid/timeout channels transmit `cm: null` (never `0`). **Never triggers SOS.** |
| **`DEVICE_CONTROL`** | `0000FE62-...` | `WRITE \| WRITE_NR` | Future validated device control channel. |
| **`DEVICE_STATUS`** | `0000FE63-...` | `READ \| NOTIFY` | Device health summary (`DEVICE_STATUS`, healthy/degraded sensor counts). |
| **`SOS_EVENT`** | `0000FE64-...` | `READ \| NOTIFY` | Dedicated emergency channel (`type:"SOS_EVENT"`, `eventId`, `seq`). **Only a validated `SOS_EVENT` with monotonic sequence tracking can enter the SOS workflow.** |
| **`BUTTON_EVENT`** | `0000FE65-...` | `READ \| NOTIFY` | Physical SOS/Assistant button state changes. |

---

## Hardware & Arduino IDE Quickstart

> [!WARNING]
> **Mandatory Electrical Safety Checks Before Connecting Hardware:**
> - **5V Echo Protection:** ESP32 GPIOs are **3.3V only (not 5V tolerant)**. Every 5V HC-SR04 `ECHO` pin (`GPIO 14, 27, 33, 19`) requires a $1\,\text{k}\Omega / 2\,\text{k}\Omega$ voltage divider or level shifter.
> - **External Servo 5V Rail:** Power the servo motor (`GPIO 18`) from an external regulated 5V source with a **common GND** to the ESP32. Never power from the ESP32 3.3V regulator.
> - **Actuator & Power Safety:** Drive motors/buzzers via transistor/MOSFET stages with flyback diodes (1N4148), and use an ultra-low-dropout regulator (AP2112K-3.3 / ME6211; avoid AMS1117 on single-cell Li-Ion).

### Provisional GPIO Mapping (`ESP32 Dev Module`)

| Channel / Component | TRIG / Signal | ECHO | Verification Status |
| :--- | :--- | :--- | :--- |
| **Left Ultrasonic** | `GPIO 13` | `GPIO 14` | Provisional (Check JTAG) |
| **Front Ultrasonic** | `GPIO 26` | `GPIO 27` | Provisional |
| **Right Ultrasonic** | `GPIO 32` | `GPIO 33` | Provisional |
| **Downward Ultrasonic** | `GPIO 23` | `GPIO 19` | Provisional (Check SPI) |
| **Servo Motor** | `GPIO 18` | — | Provisional (50 Hz, 500–2400 µs) |
| **Status LED** | `GPIO 2` | — | Onboard ESP32 Dev Module LED |

### Flashing via Arduino IDE
1. Open [`firmware/arduino/NAVICANE_ESP32_FIRMWARE/NAVICANE_ESP32_FIRMWARE.ino`](firmware/arduino/NAVICANE_ESP32_FIRMWARE/NAVICANE_ESP32_FIRMWARE.ino) in Arduino IDE.
2. Select **Board:** `ESP32 Dev Module`, **Flash Size:** `4MB (32Mb)`, **Serial Monitor:** `115200 baud`.
3. By default, `#define NAVICANE_USE_PHYSICAL_SENSORS 0` runs safe mock-sensor telemetry so you can test BLE & Serial output immediately. Set to `1` **only** after Echo protection and wiring are verified.

---

## Repository Structure

```text
navicane/
├── .github/workflows/
│   ├── auto-merge.yml              # Scoped native auto-merge bot for eligible PRs
│   └── deploy.yml                  # GitHub Pages production deployment
├── docs/                           # Phase 1–5 frozen engineering contracts & test specs
├── firmware/
│   ├── arduino/NAVICANE_ESP32_FIRMWARE/
│   │   └── NAVICANE_ESP32_FIRMWARE.ino  # Single-file Arduino IDE export (Phases 2A–4)
│   ├── include/navicane/
│   │   ├── acquisition/            # 4-ch SequentialAcquisitionScheduler
│   │   ├── actuators/              # Buzzer, Vibration, LED, Servo controllers
│   │   ├── alerts/                 # AlertManager & Multimodal FeedbackCoordinator
│   │   ├── ble/                    # TelemetryEncoder & NavicaneBleService (FE60–FE65)
│   │   ├── config/                 # Provisional HardwareProfile
│   │   ├── diagnostics/            # Rate-limited SerialDiagnostics
│   │   ├── environment/            # EnvironmentSnapshot & forward states
│   │   ├── filtering/              # MedianFilter<N>
│   │   ├── hal/                    # IGpio, IPwm, ISensor, IButton, actuator HALs
│   │   ├── input/                  # DebouncedButton (SOS & Assistant)
│   │   ├── intelligence/           # ObstacleDetector, WallTracker, GroundMonitor, DecisionEngine
│   │   └── sensors/                # UltrasonicSensor, MockSensor, SensorValidator, SensorManager
│   ├── src/main.cpp                # PlatformIO ESP32 entry point
│   ├── test/                       # Host C++14 unit tests (test_phase2a..4.cpp)
│   └── platformio.ini              # PlatformIO esp32dev & native test config
├── mobile/
│   ├── android/                    # Native Kotlin + Jetpack Compose + BluetoothGatt app
│   └── ios/                        # Native Swift + SwiftUI + CoreBluetooth + XCTest package
├── public/brand/                   # NAVICANE pixel banner, logo & hero artwork
├── relay/                          # Dependency-free Node.js HTTP/WebSocket relay & auth
├── src/
│   ├── app/                        # Hash router & root App shell
│   ├── devices/ble/                # Web Bluetooth, telemetryProtocol.js & mock simulators
│   └── features/                   # sos (Home), sensors, environment, alerts, auth, caregiver, settings
└── tests/                          # JS protocol unit tests & relay integration tests
```

---

## Quickstart & Verification Commands

### 1. Web PWA & Relay Server
```bash
npm ci
npm run dev                  # Starts Vite PWA at http://localhost:5173
node relay/server.mjs        # Starts HTTP/WS relay at http://localhost:8787
npm run build                # Builds production dist/ bundle
npm run test:relay           # Runs relay auth & WebSocket verification
node tests/unit/test-ble-telemetry.mjs  # Runs BLE telemetry protocol unit tests
```
- **Live Routes:** `#/home` • `#/sensors` • `#/environment` • `#/alerts` • `#/settings` • `?demo=1#/home`

### 2. ESP32 Firmware & Host C++ Unit Tests
```bash
# Build ESP32 Dev Module firmware via PlatformIO
python -m platformio run -d firmware -e esp32dev

# Compile & run all C++14 host unit tests (Phases 2A–4)
g++ -std=c++14 -DUNIT_TEST -Wall -Wextra -I firmware/include firmware/test/test_phase2a.cpp -o t2a && ./t2a
g++ -std=c++14 -DUNIT_TEST -Wall -Wextra -I firmware/include firmware/test/test_phase2b.cpp -o t2b && ./t2b
g++ -std=c++14 -DUNIT_TEST -Wall -Wextra -I firmware/include firmware/test/test_phase2c.cpp -o t2c && ./t2c
g++ -std=c++14 -DUNIT_TEST -Wall -Wextra -I firmware/include firmware/test/test_phase3.cpp -o t3 && ./t3
g++ -std=c++14 -DUNIT_TEST -Wall -Wextra -I firmware/include firmware/test/test_phase4.cpp -o t4 && ./t4
```

### 3. Native Mobile Apps (Android & iOS)
```bash
# Android (Kotlin unit tests + Debug APK build)
gradle -p mobile/android testDebugUnitTest assembleDebug --no-daemon

# iOS (Run on macOS with Xcode 15+)
cd mobile/ios && swift test
```

---

## Governance & Engineering Documentation

<details>
<summary><strong>Click to expand complete Phase 1–5 Engineering Contract & Architecture Index</strong></summary>

| Document | Purpose |
| :--- | :--- |
| [Phase Status Dashboard](docs/PHASE_STATUS.md) | Live gate status across Phases 1–10 |
| [Hardware Inventory & Pin Contract](docs/HARDWARE_INVENTORY.md) | ESP32 electrical constraints, ULDO rules & GPIO assignments |
| [Sensor Integration Contract](docs/SENSOR_INTEGRATION_CONTRACT.md) | User-centric coordinate frame, beam cones & validation filter |
| [Product Requirements (PRTM)](docs/PRODUCT_REQUIREMENTS.md) | Traceability matrix & safety boundaries |
| [Obstacle Detection Specification](docs/OBSTACLE_DETECTION_SPECIFICATION.md) | Hysteresis bands, persistence & degraded coverage rules |
| [Wall Awareness & Transition Logic](docs/WALL_AWARENESS_LOGIC.md) | 5-state lateral wall tracking & wall-end state machine |
| [Alert & Vibration Protocol](docs/ALERT_AND_VIBRATION_PROTOCOL.md) | 6-level priority matrix & tactile/acoustic patterns |
| [BLE Protocol Specification](docs/BLE_PROTOCOL.md) | Standardized UUIDs (`FE60`–`FE65`), JSON schemas & deduplication |
| [Backend API Contract](docs/API_CONTRACT.md) | Protected `/api/v1/*` endpoints & atomic stop contract |
| [SOS State Machine](docs/SOS_STATE_MACHINE.md) | Persisted SOS lifecycle & 10-minute cadence rules |
| [Android/iOS Capability Matrix](docs/ANDROID_IOS_CAPABILITY_MATRIX.md) | Native BLE, background & OS handoff boundaries |
| [iOS BLE Integration Guide](docs/IOS_BLE_INTEGRATION.md) | CoreBluetooth background limits & macOS/Xcode build steps |
| [Unified Web + Mobile Architecture](docs/UNIFIED_WEB_MOBILE_ARCHITECTURE.md) | Cross-platform ecosystem & Phase 6 readiness |
| [Security & Privacy Specification](docs/SECURITY_AND_PRIVACY.md) | Threat model, token isolation & 30-day retention rules |
| [Test Strategy](docs/TEST_STRATEGY.md) | Verification pyramid & pass/fail gates |
| [Real-World Scenario Tests](docs/REAL_WORLD_SCENARIO_TESTS.md) | 25 acceptance scenarios (`ENV-01`..`15`, `CON-01`..`10`) |

</details>

---

## License & Attribution

NAVICANE is released under the [MIT License](LICENSE). Third-party notices and upstream attributions are documented in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
