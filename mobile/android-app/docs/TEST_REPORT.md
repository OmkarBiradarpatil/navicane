# NAVICANE Android Test Report

**Branch:** `feature/navicane-android-app`  
**Last Updated:** 2026-12-14

## Automated Unit & Widget Tests

| Suite | File | Scope | Local Status | CI Status |
| :--- | :--- | :--- | :--- | :--- |
| BLE Parser & Dedup | `test/ble_telemetry_parser_test.dart` | GATT v1 JSON parsing, malformed frames, `SequenceTracker`, `SosEventDeduplicator` | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |
| Location Service | `test/location_service_test.dart` | GPS disabled, approximate-only, freshness/stale, timeout | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |
| SOS Coordinator | `test/sos_coordinator_test.dart` | GPS fallback, offline idempotent retry, caregiver stop-sharing | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |
| Permission Service | `test/permission_service_test.dart` | Granted, denied, permanentlyDenied, settings handoff | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |
| API & Security | `test/api_models_test.dart` | HTTPS URL validation, coordinate/token log redaction, DTO serialization | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |
| App Smoke | `integration_test/app_smoke_test.dart` | App bootstrap widget smoke test | **BLOCKED (No local Flutter SDK)** | **PENDING CI RUN** |

## Physical Hardware & End-to-End Tests

| Test | Device / Target | Status | Blocker |
| :--- | :--- | :--- | :--- |
| APK Install & Launch | Physical Android Device | **BLOCKED** | No physical Android device / ADB connected in workspace |
| ESP32 BLE Scan & GATT FE60–FE65 | Physical ESP32 Cane | **BLOCKED** | Hardware sign-off pending (`hardwareVerified = false`) & no ESP32 connected |
| Live GPS + Backend SOS + Telegram | Deployed HTTPS Backend + `@NavicaneCareBot` | **BLOCKED** | No deployed production HTTPS backend URL in environment |
