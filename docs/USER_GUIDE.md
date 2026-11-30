# NAVICANE — User Guide

**Product:** NAVICANE Smart Assistive Cane  
**Document Version:** 1.0.0  
**Target Audience:** End-Users (Visually Impaired Individuals, Mobility Users, and Families)  
**Safety Classification:** **Assistive Research Prototype — Not a Certified Medical or Safety Device**

---

> [!IMPORTANT]
> **ESSENTIAL SAFETY NOTICE**  
> NAVICANE is an assistive research prototype designed to supplement mobility. It **does NOT replace** a standard white cane, guide dog, mobility training, or personal vigilance. It does **not** guarantee collision prevention, drop-off detection under all surfaces, or automated emergency service dispatch. Never rely on NAVICANE as a sole means of navigation.

---

## 1. What NAVICANE Does and Does Not Do

### What NAVICANE Does:
- **Obstacle Proximity Awareness:** Detects physical objects ahead, to the left, and to the right using multi-channel ultrasonic acoustic sensors.
- **Immediate Local Haptic & Audio Alerts:** Vibrates the handle and sounds distinct buzzer tones when an obstacle moves within warning ($1.5\,\text{m}$) or critical ($0.5\,\text{m}$) distance.
- **Physical SOS Emergency Trigger:** Allows the user to press and hold a dedicated handle button for $1.5\,\text{seconds}$ to trigger an emergency broadcast to paired caregivers via Bluetooth.
- **Companion Mobile Sync:** Connects to an Android or iOS smartphone over Bluetooth Low Energy (BLE) to transmit real-time telemetry and forward location breadcrumbs during emergencies.

### What NAVICANE Does NOT Do:
- It does **not** identify specific objects (e.g., cannot distinguish a wall from a person or a chair).
- It does **not** detect thin wires, transparent glass panels, or deep downward drop-offs under all lighting or terrain conditions.
- It does **not** guarantee cellular reception or GPS satellite fix in underground spaces, basements, or dense concrete structures.
- It does **not** automatically dial national emergency services (e.g., 911 or 112) without phone integration.

---

## 2. Cane Anatomy & Components

1. **Ergonomic Handle:** Houses the primary haptic vibration motor and tactile buttons.
2. **Emergency SOS Button (Red Tactile Switch):** Located near the thumb rest. A continuous press of $1.5\,\text{seconds}$ triggers an active emergency.
3. **Voice/Assistant Button (Side Switch):** Short press provides audio status cues (battery, connection state).
4. **Ultrasonic Sensor Cluster:**
   - **Forward Sensor (Front):** Detects head-height and waist-height obstacles directly ahead ($20\text{--}400\,\text{cm}$).
   - **Left Sensor:** Monitors walls and doorways to the left.
   - **Right Sensor:** Monitors obstacles and walls to the right.
   - **Downward Sensor:** Angled towards the ground ahead to detect elevation changes and drop-offs.
5. **Acoustic Buzzer:** Integrated into the lower grip for proximity pitch modulation.
6. **Battery Compartment & Micro-USB Charging Port:** Located at the base of the handle.

---

## 3. Power, Charging, and Setup

### 3.1 Charging
- Insert a standard Micro-USB cable into the charging port.
- Charging LED will illuminate **Red** while charging and turn **Green** when fully charged ($4.2\,\text{V}$).
- Typical charge time from empty: approximately $2.5\,\text{hours}$.
- Operating battery life: approximately $6\text{--}8\,\text{hours}$ of continuous scanning.

### 3.2 Powering On / Off
- **Power On:** Slide the power switch on the underside of the handle to **ON**. The buzzer will emit a short two-tone ascending chirp, and the handle will vibrate briefly.
- **Power Off:** Slide the switch to **OFF**. All sensors and wireless radios will power down immediately.

---

## 4. Understanding Local Alerts (Buzzer & Vibration)

NAVICANE operates locally on the cane. You do **not** need a phone or internet connection for local obstacle alerts:

| Zone | Distance | Vibration Pattern | Buzzer Pattern | Meaning |
| :--- | :--- | :--- | :--- | :--- |
| **Safe** | $>1.5\,\text{m}$ ($>150\,\text{cm}$) | None | Silent | Path clear ahead. |
| **Warning** | $0.5\text{--}1.5\,\text{m}$ ($50\text{--}150\,\text{cm}$) | Intermittent pulse (low speed) | Slow intermittent beep | Approaching an obstacle. Proceed with caution. |
| **Critical** | $<0.5\,\text{m}$ ($<50\,\text{cm}$) | Rapid continuous vibration | Rapid high-pitch beep | Immediate hazard directly ahead. Stop or alter course. |
| **SOS Active** | Emergency Active | Distinct pulsing SOS pattern | Repeating alert warble | Emergency alert broadcast in progress. |

---

## 5. Pairing with Mobile Companion App

1. Turn on Bluetooth on your Android or iPhone handset.
2. Launch the **NAVICANE Mobile App**.
3. Grant **Bluetooth** and **Location** permissions when prompted. (Location is required by your phone OS to provide emergency GPS coordinates).
4. Tap **Connect Cane**. Select `Navicane-Cane` from the list.
5. Once paired, the app will display real-time sensor ranges and battery percentage.

---

## 6. How the Emergency SOS Works

1. **Triggering SOS:** Press and hold the thumb SOS button for **$1.5\,\text{seconds}$**.
2. **Local Feedback:** The cane handle vibrates with a distinct three-pulse pattern.
3. **Mobile Dispatch:**
   - The cane transmits an emergency frame to your phone via Bluetooth.
   - The phone acquires your current GPS location.
   - If connected to cellular data, the phone immediately transmits the alert to the NAVICANE Cloud.
   - Paired caregivers receive an urgent Telegram alert containing your name, battery level, and a live map link.
4. **Offline Resilience:** If you have no mobile service (e.g., in an elevator or subway), the alert is saved safely to your phone's memory. As soon as cellular connection returns, the phone automatically dispatches the alert without needing you to press the button again.

---

## 7. Troubleshooting & Care

- **Cane is silent or not vibrating:** Check battery level. Ensure power switch is in ON position.
- **Continuous buzzing when path is clear:** Check sensor lenses for dirt, mud, or raindrops. Wipe clean with a dry microfiber cloth.
- **App says "Disconnected":** Ensure cane is within $5\,\text{meters}$ of the phone. Toggle phone Bluetooth off and on, then tap "Scan".
- **Water Exposure:** NAVICANE is splash-resistant (IP42 rating); do **not** submerge the handle in water or expose to heavy rainstorms.
