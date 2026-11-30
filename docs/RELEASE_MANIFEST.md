# NAVICANE — Official Release Manifest

**Release Version:** `v0.9.0-rc.1` (Software Release Candidate — Physical Hardware Validation Pending)  
**Release Date:** November 30, 2026  
**Authoritative Plan:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**License:** MIT / Open Source Core  
**Software Budget:** **₹0.00 (Zero Commercial Spend)**  

---

## 1. Subsystem Versioning Matrix

| Subsystem Component | Version Identifier | Build Target / Platform | Release Status |
| :--- | :---: | :--- | :--- |
| **Project Core** | `v0.9.0-rc.1` | Unified Git Monorepo | Release Candidate 1 |
| **ESP32 Firmware** | `1.0.0-rc.1` | ESP32-WROOM-32D (PlatformIO) | Software Verified; Physical Flash Blocked |
| **Android Companion** | `1.0.0` (vCode 1) | Android 8.0+ (API 26..34) | Reproducible Gradle Debug/Release Build |
| **iOS Companion** | `1.0.0` (bld 1) | iOS 16.0+ (Swift 5.9+) | Core Framework & Views Verified |
| **FastAPI Backend** | `v1.0.0` | Python 3.12+ / Uvicorn | 26 REST Endpoints Verified |
| **Database Schema** | `0004` | PostgreSQL 16 / Alembic | Migrations `0001`..`0004` Complete |
| **BLE Protocol** | `Version 1` | UTF-8 JSON Wire Contract | Authoritative & Frozen Across Stack |
| **Web Dashboard** | `1.0.0` | React 18 / Vite 5 | Production Bundle Compiled (1609 modules) |

---

## 2. Test Verification Summary

| Test Suite | Total Executed | Passed | Failed | Skipped | Blocked / Not Executed | Executable Pass Rate |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Backend API & SOS (Pytest)** | 31 | 30 | 0 | 1 | 0 | **100%** |
| **Firmware Local Intel (C++14)** | 16 | 16 | 0 | 0 | 0 | **100%** |
| **Frontend BLE Web (Node.js)** | 5 | 5 | 0 | 0 | 0 | **100%** |
| **Android Companion Unit (JUnit)** | 5 | 5 | 0 | 0 | 0 | **100%** |
| **Database Backup & Restore** | 1 | 1 | 0 | 0 | 0 | **100%** |
| **Hardware Safety Gates (Gate 1)** | 4 | 0 | 0 | 0 | 4 | N/A (Safety Block) |
| **Physical Cane / Bench E2E** | 6 | 0 | 0 | 0 | 6 | N/A (Hardware Absent) |
| **Total Test Suite** | **68** | **57** | **0** | **1** | **10** | **100% (Executable)** |

---

## 3. Distributable Artifacts & Checksums

| Artifact Path | Subsystem | Format | SHA-256 Checksum |
| :--- | :--- | :--- | :--- |
| `dist/index.html` | Frontend | HTML5 | `43224213fc817df02ef70d220811eef2a91e5287f3dd686733f380bc8f7c9e11` |
| `dist/assets/index-Bo2ikR1b.js` | Frontend | JavaScript | `5df47be547e3352723c3d5e21976a445fa8ae8ee7452d3a339714856f966d588` |
| `dist/assets/index-Co_fPF3X.css` | Frontend | CSS3 | `b18d2da9092fc51a0ae5aa667cb502f6eb85efbe5bf0cae1ee0920aa9066667d` |
| `scripts/db_ops.py` | Operations | Python 3 | `a90fe0cf369527f730c451662923c0fec443585d774fbe42c33c3a4f6d33b5c7` |
| `docs/BLE_WIRE_CONTRACT_V1.md` | Protocol | Markdown | `02934ff244e4fae7592cf357877ce56ef0d9f0f972b9a767417e97f5d4719e76` |

---

## 4. Hardware Safety Disclaimers & Known Blockers

1. **Hardware Safety Gate 1:** Flashing physical hardware is halted until Developer A reconciles the pinout contradiction between `HARDWARE_INVENTORY.md` and `firmware/include/navicane/config/hardware_profile.h`.
2. **Voltage Divider Mandatory:** $1.0\,\text{k}\Omega : 2.0\,\text{k}\Omega$ resistor dividers must be placed on all 4 HC-SR04 Echo lines to prevent $5\,\text{V}$ logic from damaging the ESP32 $3.3\,\text{V}$ input pads.
3. **External Pull-Up Mandatory:** An external $10\,\text{k}\Omega$ pull-up resistor to $+3.3\,\text{V}$ is required on the SOS button pin (GPIO 34/35).
4. **Prototype Disclaimer:** NAVICANE is an assistive research prototype and does not replace certified mobility aids or professional care.
