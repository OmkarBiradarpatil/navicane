# NAVICANE Android Companion Application

> [!IMPORTANT]
> **Download Installable Android APK:**
> - **Latest Verified CI Build (`app-debug.apk` + `SHA256SUMS.txt`):** Download the `navicane-android-apk` artifact from the latest successful run on [NAVICANE Android CI & Release](https://github.com/OmkarBiradarpatil/navicane/actions/workflows/android-release.yml).
> - **Signed Release Builds (`android-v*`):** Published on [GitHub Releases](https://github.com/OmkarBiradarpatil/navicane/releases) once the four Android signing secrets are configured in repository settings.

**Package ID:** `com.navicane.app`  
**Operating Mode:** Foreground-Only (BLE + GPS active while app is open)  
**Supported Android:** Android 8.0+ (minimum API 26; target API 34)

---

## Product Overview

NAVICANE Android (`mobile/android-app/`) is the isolated Flutter/Dart companion application for the NAVICANE ESP32 smart cane. It connects as a BLE Central to the ESP32 peripheral using the frozen NAVICANE BLE GATT v1 contract (`FE60`–`FE65`), acquires fresh foreground GPS fixes, and dispatches authenticated SOS sessions and 10-minute location updates to the existing NAVICANE FastAPI backend.

## Architecture & Stack

- **Framework:** Flutter 3.27.4 / Dart (`>=3.4.0 <4.0.0`)
- **State Management:** `provider`
- **BLE Central:** `flutter_blue_plus` (`0000FE60` service, `FE61`–`FE65` characteristics, MTU 247)
- **Location:** `geolocator` (`LocationAccuracy.high`, foreground-only)
- **Permissions:** `permission_handler` (Android 12+ `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`, Android <=11 legacy BLE + location, foreground location)
- **Networking & Security:** `http` + `flutter_secure_storage` (EncryptedSharedPreferences / Android Keystore)

## Requirements & Setup

1. Flutter SDK `3.27.4` (stable)
2. Java 17 (`JAVA_HOME`)
3. Android SDK Platform 35 (compiles against API 35, targets API 34)
4. Configured HTTPS NAVICANE backend URL (entered in **Settings**)

```bash
cd mobile/android-app
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
flutter build apk --release
```

> A local release build is installable only after configuring a release keystore in `android/key.properties`. The CI pipeline verifies APK signatures with `apksigner` before uploading any downloadable package.

## APK Installation

1. For an installable test build, download `app-debug.apk` from the `navicane-android-apk` artifact on a successful [Android CI run](https://github.com/OmkarBiradarpatil/navicane/actions/workflows/android-release.yml).
2. On your Android device, enable **Install unknown apps** for your file manager/browser.
3. Tap the APK to install.
4. CI debug APKs use the runner's debug signing key. Uninstall an older CI debug build before installing a build from a different run if Android rejects it as an update.

## Bluetooth Pairing & GPS Permissions

- **Bluetooth:** Open **Permissions** and grant **Bluetooth Scan** and **Bluetooth Connect** (Android 12+), or **Bluetooth + Location** (Android 11 and earlier). Power on the ESP32 cane and scan from the **Cane** tab.
- **GPS:** Grant **While using the app** and ensure **Precise** location is enabled. NAVICANE never requests `ACCESS_BACKGROUND_LOCATION`.

## Backend Configuration

- Open **Settings → NAVICANE Backend Server** and enter your deployed HTTPS backend URL (e.g., `https://api.example.com`).
- `localhost` is never hardcoded as a production URL.

## Known Limitations & Blockers

1. **Foreground-Only Mode:** BLE monitoring and 10-minute GPS sharing pause if the app is closed or terminated.
2. **Physical Hardware Sign-Off:** ESP32 firmware `hardwareVerified` is currently `false` pending hardware GPIO & electrical safety sign-off (`HARDWARE_HANDOVER.md`).
3. **Production Backend Deployment:** End-to-end online SOS & Telegram delivery requires a reachable deployed NAVICANE FastAPI server.
4. **Release Signing Secrets:** Signed release APKs require `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` configured in GitHub Actions Secrets. Without these secrets, CI publishes only the signature-verified debug APK and will not upload an unsigned release APK.
