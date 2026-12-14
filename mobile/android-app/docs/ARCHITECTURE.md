# NAVICANE Android Architecture

## Module Layout

- `lib/core/config/app_config.dart` — Protocol constants, HTTPS URL validation, log redaction helpers
- `lib/core/theme/navicane_theme.dart` — Accessible cloud-white Material 3 theme
- `lib/models/` — Typed BLE frames, GPS snapshots, and FastAPI `/api/v1/*` DTOs
- `lib/services/ble_telemetry_parser.dart` — Strict UTF-8 JSON decoder, `SequenceTracker`, `SosEventDeduplicator`
- `lib/services/ble_service.dart` — `flutter_blue_plus` foreground BLE Central & auto-reconnect
- `lib/services/location_service.dart` — `geolocator` foreground GPS acquisition & freshness evaluator
- `lib/services/permission_service.dart` — Runtime permission state & Android Settings handoff
- `lib/services/api_client.dart` — HTTPS client with `flutter_secure_storage` & JWT refresh rotation
- `lib/services/sos_coordinator.dart` — Idempotent SOS submission, offline retry queue, 10-min sharing loop
- `lib/features/` — Modular UI screens (Splash, Onboarding, Permissions, Discovery, Live Status, GPS, SOS, History, Settings, Dashboard)

## Operating Mode

`WidgetsBindingObserver` in `lib/app/navicane_app.dart` pauses BLE scanning/reconnection and the 10-minute location timer whenever the app leaves the foreground (`AppLifecycleState != resumed`).
