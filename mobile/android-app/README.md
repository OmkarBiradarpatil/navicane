# NAVICANE Android Companion Application

> [!IMPORTANT]
> **Download Android APK (Public Release):**
> - **Release Page:** [NAVICANE Android Releases](https://github.com/OmkarBiradarpatil/navicane/releases/tag/android-v1.0.0)
> - **Direct APK Download:** [`app-release.apk`](https://github.com/OmkarBiradarpatil/navicane/releases/download/android-v1.0.0/app-release.apk)
> - **SHA-256 Checksum:** [`SHA256SUMS.txt`](https://github.com/OmkarBiradarpatil/navicane/releases/download/android-v1.0.0/SHA256SUMS.txt)

**Package ID:** `com.navicane.app`  
**Operating Mode:** Foreground-Only (BLE + GPS active while app is open)  
**Supported Android:** Android 8.0+ (API 26–34)

---

## Product Overview

NAVICANE Android (`mobile/android-app/`) is the isolated Flutter/Dart companion application for the NAVICANE ESP32 smart cane. It connects as a BLE Central to the ESP32 peripheral using the frozen NAVICANE BLE GATT v1 contract (`FE60`–`FE65`), acquires fresh foreground GPS fixes, and dispatches authenticated SOS sessions and 10-minute location updates to the existing NAVICANE FastAPI backend.

## Architecture & Stack

- **Framework:** Flutter 3.24.5 / Dart (`>=3.4.0 <4.0.0`)
- **State Management:** `provider`
- **BLE Central:** `flutter_blue_plus` (`0000FE60` service, `FE61`–`FE65` characteristics, MTU 247)
- **Location:** `geolocator` (`LocationAccuracy.high`, foreground-only)
- **Permissions:** `permission_handler` (Android 12+ `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`, Android <=11 legacy BLE, foreground location)
- **Networking & Security:** `http` + `flutter_secure_storage` (EncryptedSharedPreferences / Android Keystore)

## Requirements & Setup

1. Flutter SDK `3.24.5` (stable)
2. Java 17 (`JAVA_HOME`)
3. Android SDK Platform 34 & Build-Tools 34.0.0
4. Configured HTTPS NAVICANE backend URL (entered in **Settings**)

```bash
cd mobile/android-app
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
flutter build apk --release
```

## APK Installation

1. Download the APK from GitHub Releases (`android-v*`) or `mobile/android-app/build/app/outputs/flutter-apk/app-release.apk`.
2. On your Android device, enable **Install unknown apps** for your file manager/browser.
3. Tap the APK to install.

## Bluetooth Pairing & GPS Permissions

- **Bluetooth:** Open **Permissions** and grant **Bluetooth Scan** and **Bluetooth Connect** (Android 12+). Power on the ESP32 cane and scan from the **Cane** tab.
- **GPS:** Grant **While using the app** and ensure **Precise** location is enabled. NAVICANE never requests `ACCESS_BACKGROUND_LOCATION`.

## Backend Configuration

- Open **Settings → NAVICANE Backend Server** and enter your deployed HTTPS backend URL (e.g., `https://api.example.com`).
- `localhost` is never hardcoded as a production URL.

## Known Limitations & Blockers

1. **Foreground-Only Mode:** BLE monitoring and 10-minute GPS sharing pause if the app is closed or terminated.
2. **Physical Hardware Sign-Off:** ESP32 firmware `hardwareVerified` is currently `false` pending hardware GPIO & electrical safety sign-off (`HARDWARE_HANDOVER.md`).
3. **Production Backend Deployment:** End-to-end online SOS & Telegram delivery requires a reachable deployed NAVICANE FastAPI server.
4. **Release Signing Secrets:** Production release APKs require `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` configured in GitHub Actions Secrets.
