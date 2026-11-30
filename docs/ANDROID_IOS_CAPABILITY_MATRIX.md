# NAVICANE Android & iOS Mobile Capability Matrix

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Platform Capability Comparison

| Capability | Android (Kotlin / Jetpack) | iOS (Swift / CoreBluetooth) | Design Constraint / Workaround |
| :--- | :--- | :--- | :--- |
| **Web Bluetooth in Browser** | Supported in Chrome / Edge (`navigator.bluetooth`). | **Not supported** by Apple in WebKit / Safari. | PWA Web Bluetooth is only suitable for Android prototype. Production requires native apps. |
| **Background BLE Central** | Supported via Foreground Service with `connectedDevice` type. | Supported via CoreBluetooth background mode (`bluetooth-central`). | App can receive button press when phone screen is locked. |
| **Background Location Capture** | Requires `ACCESS_BACKGROUND_LOCATION` (Play Store strict review). | Requires `CLAuthorizationStatus.authorizedAlways`. | Fallback to last-known location if background acquisition is delayed by OS battery saver. |
| **Assistant Button Trigger** | Cannot universally hijack Google Assistant. Can launch app's internal voice assistant or Intent. | Cannot programmatically force-open Siri. Can provide Siri Shortcut / App Intent. | Dedicated in-app voice recognition fallback + dialer intent. |
| **Emergency Calling Handoff** | Launches native phone dialer (`Intent.ACTION_DIAL`) pre-populated with emergency contact. | Opens `tel://<number>` URL scheme. Requires user tap to confirm call. | Never claim a call was placed until user confirms system handoff. |
| **Walking Navigation** | Launches Google Maps (`google.navigation:q=...&mode=w`). | Launches Apple Maps (`http://maps.apple.com/?daddr=...&dirflg=w`). | Opens walking navigation to user's saved emergency safe point. |

---

## 2. Realistic Safety Claims

1. **No Universal Voice Hijacking:** Neither iOS nor Android permits a third-party Bluetooth peripheral to arbitrarily hijack system Siri or Google Assistant from background without user activation or accessibility privileges. NAVICANE provides a clean in-app voice screen and OS-compliant Shortcuts.
2. **Background Throttling:** Both iOS and Android apply aggressive power management. Location updates in background are batched to the 10-minute cadence to preserve battery and comply with OS background execution limits.
