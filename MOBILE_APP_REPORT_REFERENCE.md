# NAVICANE Android Companion Application — Technical Reference for Final Project Report

> **Purpose of this document:** This is an original, implementation-accurate technical reference describing the **NAVICANE Android Companion Application** (`mobile/android-app`) and its integration with the ESP32 cane firmware and FastAPI backend. You can provide this file to Claude to draft your final academic project report in original academic prose (targeting <10% plagiarism/similarity).

---

## 1. Role of the Mobile Application in the NAVICANE System

The NAVICANE Android application (`com.navicane.app`) serves as the central mobile bridge between the wearable ESP32-based smart cane and remote caregiver alerting services. Because the ESP32 microcontroller does not possess native cellular connectivity, GPS hardware, or speech synthesis for a Bluetooth earpiece, the Android application fulfills five core responsibilities:

1. **Bluetooth Low Energy (BLE) Telemetry & Command Bridge:** Maintains an active GATT connection with the ESP32 cane, parses structured sensor/event frames, and transmits voice-confirmed fall responses (`FALL_OK` / `FALL_SOS`).
2. **Spoken Earpiece Guidance & Voice Interaction:** Converts critical cane alerts and emergency prompts into spoken audio routed to the user's phone speaker or connected Bluetooth earpiece, while providing a hands-free microphone listener for fall confirmation and one-tap Amazon Alexa activation.
3. **Tamper-Checked Always-On GPS Acquisition:** Collects validated device GPS coordinates (with mock-location rejection) even when the app is backgrounded or the screen is locked.
4. **Full-Screen Bystander Emergency Display:** Automatically brings the app to the foreground, keeps the display awake, and presents critical medical and caregiver contact information to nearby helpers during an active SOS.
5. **Caregiver & Telegram Bot Management:** Generates single-use, single-device `@NavicaneCareBot` linking URLs without requiring caregiver email registration, and synchronizes emergency state with the backend.

---

## 2. Application Architecture & Technology Stack

- **Framework & Language:** Flutter (Dart SDK `>=3.4.0 <4.0.0`) with native Android platform channels in Kotlin (`MainActivity.kt`, `NavicaneForegroundService.kt`).
- **State Management:** `provider` (`MultiProvider` in `lib/app/navicane_app.dart`), coordinating six long-lived services:
  - `PermissionService` (`lib/services/permission_service.dart`)
  - `NavicaneApiClient` (`lib/services/api_client.dart`)
  - `BleService` (`lib/services/ble_service.dart`)
  - `LocationService` (`lib/services/location_service.dart`)
  - `SosCoordinator` (`lib/services/sos_coordinator.dart`)
  - `VoiceManager` (`lib/services/voice_manager.dart`)
- **Key Packages (`pubspec.yaml`):** `flutter_blue_plus` (BLE), `geolocator` (GPS + mock detection), `permission_handler` (runtime permissions), `flutter_tts` (text-to-speech), `flutter_secure_storage` (encrypted token/session storage), `shared_preferences` (settings), `url_launcher` (Telegram/Maps/Dialer intents), and `http` (REST transport).

---

## 3. BLE Protocol Integration (`BleService`)

The mobile app communicates with the ESP32 Dev Module over the preserved custom BLE GATT service and characteristic UUIDs (`FE60` through `FE65`). Incoming notifications are parsed into typed frames and dispatched to dedicated callbacks:

- **`ALERT_EVENT`:** Obstacle, wall tracking (`WALL_DETECTED` / `WALL_ENDED`), critical forward obstacle, and ground anomaly events.
- **`FALL_CONFIRMATION_REQUIRED`:** Triggers the voice fall-confirmation workflow and records the matching `eventId`.
- **`SOS_EVENT`:** Validated emergency events (physical SOS button 2.5-second hold or unacknowledged fall timeout) routed through deduplication before invoking `SosCoordinator.triggerSosFromBle(...)`.
- **`BUTTON_EVENT`:** Hardware assistant button press (`GPIO 16` on the ESP32) routed to `onAssistantEvent`.

For fall responses, `BleService.sendFallCommand(command, eventId)` encodes and writes `FALL_OK` or `FALL_SOS` back to the ESP32 control characteristic with a monotonic sequence number and timestamp.

---

## 4. Voice Guidance, Hands-Free Fall Confirmation & Alexa Integration

### 4.1 Priority-Based Text-to-Speech (`VoiceManager`)
- Implemented in `lib/services/voice_manager.dart` using `flutter_tts` with `TTS_SERVICE` declared in `AndroidManifest.xml` `<queries>` for Android 11+ compatibility.
- Supports English, Hindi, and Kannada phrases with priority queuing (`VoicePriority.emergency`, `VoicePriority.critical`, etc.) and short-window deduplication so urgent alerts are never drowned out by lower-priority announcements.
- During SOS activation (either via BLE or manual in-app trigger), `announceSosActivated(...)` speaks: *"Emergency alert activated. Check mobile for the emergency details."*
- A prominent **Stop Voice** button (`voice.stopSpeaking()`) is rendered on the emergency screen so any bystander who picks up the phone can immediately silence the voice prompt.

### 4.2 Continuous Voice-Only Fall Confirmation (`MainActivity.kt` & `PlatformService`)
- When `ble.onFallConfirmationRequired` fires, the app navigates to the SOS view, speaks the confirmation question, requests `RECORD_AUDIO` if needed, and starts a continuous native Android `SpeechRecognizer` loop (`startFallVoiceListening` / `stopFallVoiceListening` over the `com.navicane.app/platform` `MethodChannel`).
- The recognizer automatically restarts on silence or timeout (`scheduleMicRestart`) until either a valid voice response arrives or the ESP32 triggers SOS:
  - **SOS phrases** (`"send sos"`, `"sos"`, `"help me"`, `"i need help"`, `"emergency"`, `"call for help"`, `"no"`) immediately transmit `FALL_SOS`.
  - **OK phrases** (`"i'm okay"`, `"i am okay"`, `"i'm fine"`, `"i'm safe"`, `"no emergency"`, `"okay"`, `"yes"`) immediately transmit `FALL_OK`.

### 4.3 Amazon Alexa Assistant Launch
- Pressing the cane's physical assistant button (`GPIO 16`) invokes `PlatformService.launchVoiceAssistant()`.
- In `MainActivity.kt`, `openAlexaOrAssistant()` targets Amazon Alexa (`com.amazon.dee.app`) via `ACTION_VOICE_COMMAND`, `ACTION_ASSIST`, or its launcher intent before falling back to the device's default voice assistant or an in-app command sheet (`AssistantCommandSheet`).

---

## 5. Permissions, Always-On GPS & Anti-Spoofing Security

### 5.1 Runtime Permissions (`PermissionService` & `PermissionsScreen`)
- **Bluetooth (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, legacy `BLUETOOTH`):** Discovers and subscribes to the ESP32 cane.
- **Always-On Location (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`):** Requested in Android's required two-step sequence (foreground "While using the app" first, followed by "Allow all the time") so SOS and periodic location updates continue even when the app is minimized or the screen is off.
- **Appear on Top (`SYSTEM_ALERT_WINDOW`):** Allows the app to automatically surface over other apps (`bringToFront()`) when BLE connects, when a fall requires confirmation, or when an SOS event occurs.
- **Microphone (`RECORD_AUDIO`) & Foreground Service (`FOREGROUND_SERVICE_CONNECTED_DEVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`):** Supports hands-free fall confirmation and persistent background BLE/GPS operation via `NavicaneForegroundService`.

### 5.2 Location Integrity & Tamper Resistance (`LocationService`)
To prevent forged or corrupted coordinates from reaching caregivers during emergencies, `LocationService.acquireFreshLocation()` enforces strict validation before caching or transmitting any GPS fix:
1. **Mock/Spoofed GPS Rejection:** Checks `pos.isMocked`; if true, rejects the fix with `MOCK_LOCATION_REJECTED`.
2. **Coordinate Plausibility:** Verifies finite values, valid latitude (`[-90, 90]`) and longitude (`[-180, 180]`), non-negative accuracy, and rejects `(0.0, 0.0)` null-island fixes (`INVALID_COORDINATES`).
3. **Timestamp Integrity:** Rejects future-skewed timestamps more than 5 minutes ahead of UTC (`TAMPERED_TIMESTAMP`).
4. **Transport & Manifest Hardening:** `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and `android:exported="false"` on `NavicaneForegroundService`, with encrypted local credential storage (`flutter_secure_storage`).

---

## 6. Full-Screen Emergency SOS & Caregiver Synchronization

### 6.1 Distraction-Free Full-Screen Emergency Mode (`NavicaneApp` & `EmergencySosScreen`)
- When an SOS is active (`acquiringGps`, `submitting`, `unconfirmedOfflineRetrying`, or an active sharing SOS session), `NavicaneApp` replaces the tabbed dashboard with `EmergencySosScreen(fullScreenEmergency: true)`.
- `MainActivity.kt` enables `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON` (plus `setTurnScreenOn(true)` and `setShowWhenLocked(true)` on Android 8.1+), ensuring the screen remains awake and visible without requiring onlookers to unlock or search through menus.
- The top of the screen immediately presents:
  - Red **EMERGENCY SOS ACTIVE** header with **Stop Voice**
  - User's **Full Name**, **Blood Group**, and **Medical Notes**
  - One-tap **Call Caregiver** buttons (`tel:` dialer) and **Call Emergency Services (112)**
  - Live GPS coordinates, Telegram delivery status, and **Stop Location Sharing**

### 6.2 Offline Resilience & Caregiver Stop-Sharing Auto-Refresh (`SosCoordinator`)
- **Offline Queueing:** If the phone temporarily lacks internet connectivity when SOS triggers, `PendingSosSubmission` is persisted and retried every **10 seconds** (`Timer.periodic`) until accepted by the backend.
- **Periodic Location Loop:** While sharing is active, `SosCoordinator` transmits fresh GPS coordinates every **10 minutes** (`AppConfig.locationShareInterval`).
- **Real-Time Status Sync:** A **3-second** `syncActiveSession()` polling loop (`_statusSyncTimer`) checks the backend session state while SOS is active. When a caregiver taps **Stop Sharing** in Telegram, the app detects `sharingStatus == 'STOPPED'`, halts the location timer, refreshes history, and automatically exits the full-screen SOS view.

---

## 7. Direct Telegram Bot Caregiver Linking (`CaregiversScreen`)

To eliminate friction from email-based onboarding, the app supports **Direct `@NavicaneCareBot` Linking** (`POST /api/v1/telegram/direct-link`) alongside traditional email invitations:
- **Zero-Email Flow:** Tapping **Generate NavicaneCareBot Link** creates an active caregiver slot immediately and displays a one-time `https://t.me/NavicaneCareBot?start=<token>` deep link with **Open Telegram Bot**, **Copy Link**, and **Copy /start Code** buttons.
- **Untraceable & Single-Device Enforcement:** The backend generates a 256-bit cryptographic random token (`secrets.token_urlsafe(32)`), stores only its SHA-256 hash, atomically consumes it once (`LINK_PENDING` → `LINKED`), and blocks generating or claiming a second link for an already-connected slot until unlinked.
- **Linked Identity Display:** Once the caregiver taps **Start** in Telegram, the app displays the `LINKED` badge, the caregiver's Telegram `@username` or display name (`first_name` + `last_name` fallback), and `https://t.me/NavicaneCareBot`.

---

## 8. Automated Verification & Build Pipeline

The Android codebase is validated by GitHub Actions (`.github/workflows/android-release.yml`) on every push to `main` touching `mobile/android-app/**`:
- **Static Analysis:** `flutter analyze` (zero lint errors).
- **Automated Tests:** `flutter test` covering `PermissionService`, `LocationService`, `SosCoordinator`, `VoiceManager`, `BleTelemetryParser`, `AppConfig`, API models/transport, and responsive widgets.
- **APK Packaging & Verification:** `flutter build apk`, `apksigner verify`, and `SHA256SUMS.txt` checksum generation.

---

## 9. Suggested Prompt to Give Claude (For <10% Plagiarism)

When pasting this file into Claude, you can use a prompt like:

> *"Using the technical facts in `MOBILE_APP_REPORT_REFERENCE.md`, write the Software/Mobile Application chapters of my B.E. Final Project Report on NAVICANE in formal, original academic prose. Do not copy sentences verbatim from the reference; synthesize the architecture, BLE-to-cloud workflow, security mechanisms, and testing methodology in your own words with clear section headings, tables, and bulleted summaries."*
