# NAVICANE iOS CoreBluetooth Integration & Build Guide

**Specification Version:** 1.1  
**Phase:** 5 (Native iOS Companion)  
**Build Status:** **PENDING MACOS / XCODE** *(Not compiled on Windows host)*

---

## 1. Implemented Architecture (`mobile/ios/`)

- **`Package.swift`:** Swift 5.9+ package targeting iOS 16+.
- **`Info.plist`:**
  - `NSBluetoothAlwaysUsageDescription`: Required for CoreBluetooth central mode.
  - `NSLocationWhenInUseUsageDescription`: Required for phone GPS capture on SOS.
  - `UIBackgroundModes`: `bluetooth-central` for suspended peripheral notifications.
- **`Sources/NavicaneCore/TelemetryProtocol.swift`:** Protocol v1 parser and `SequenceTracker`, aligned with ESP32 `FE60`–`FE65` UUIDs.
- **`Sources/NavicaneCore/CoreBluetoothManager.swift`:** `CBCentralManager` + `CBPeripheralDelegate` implementing peripheral scan, service discovery, CCCD notifications, and automatic reconnect.
- **`Sources/NavicaneCore/LocationAndHandoffs.swift`:** `CLLocationManager`, Apple Maps walking route URL (`http://maps.apple.com/?daddr=...&dirflg=w`), and `tel://` dialer handoff.
- **`Sources/NavicaneApp/NavicaneViews.swift`:** Dark SwiftUI 5-tab companion interface.
- **`Tests/NavicaneCoreTests/TelemetryProtocolTests.swift`:** XCTest suite for telemetry parsing, version validation, and sequence tracking.

---

## 2. CoreBluetooth Background Limitations

- Apple allows suspended apps with `bluetooth-central` background mode to wake briefly on incoming notifications from subscribed characteristics (`FE61`, `FE64`).
- **Unrestricted continuous background BLE scanning and arbitrary periodic background timers are NOT permitted by iOS.**

---

## 3. Exact macOS / Xcode Build & Verification Steps

Execute on a macOS machine with Xcode 15+ installed:

```bash
cd mobile/ios

# 1. Verify Swift Package & run XCTest unit tests
swift test

# 2. Build for iOS Simulator via xcodebuild
xcodebuild -scheme NavicaneMobile \
  -destination 'platform=iOS Simulator,name=iPhone 15' \
  build
```

To package for a physical iPhone, create an Xcode App target wrapping `NavicaneRootView`, link `Info.plist`, configure an Apple Developer Team signing profile, and deploy via Xcode.
