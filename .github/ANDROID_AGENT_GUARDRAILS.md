# NAVICANE Android Agent & Commit Guardrails

These rules apply to Antigravity, automated coding agents, and human contributors working on the Android parity branch.

## Protected project boundaries

- Work on `feature/android-parity` or a short-lived branch created from it.
- Never force-push, reset shared history, delete branches, or push Android work directly to `main`.
- Do not edit the existing website surface: `src/`, `public/`, `index.html`, `vite.config.js`, `package.json`, or `package-lock.json`.
- Shared backend changes are allowed only when required for Android integration, backward compatible, covered by tests, and reviewed for website regression.
- Keep ESP32 firmware and the documented BLE contract backward compatible unless a separately approved firmware change is necessary.

The `NAVICANE Android Change Guard` workflow rejects changes to the protected website paths from Android parity pushes and pull requests. This is a CI guardrail; repository branch-protection settings must still require successful checks before merging to make the check a merge gate.

## Required local checks before every commit

Run from `mobile/android-app/`:

```bash
flutter pub get
flutter analyze
flutter test --reporter expanded
flutter build apk --debug
```

If Android Gradle configuration changes, also verify:

```bash
cd android
./gradlew --version
cd ..
flutter build apk --debug
```

Never weaken CI, skip tests, add broad analyzer ignores, or change a failing check to `continue-on-error` just to obtain a green run.

## Emergency and device-safety rules

- Never represent a BLE scan result as a connected cane.
- Only report live telemetry after receiving a valid current telemetry packet.
- Do not label a backend request as Telegram delivery; delivery requires the Telegram API's actual response.
- Never fabricate fall detection. Report it as blocked if the real sensing hardware and firmware do not provide a verified fall event.
- Keep ESP32 local obstacle feedback independent of the phone and cloud.
- Preserve emergency events during network failure and show delivery as unconfirmed/pending until the server confirms it.
- Do not place Telegram bot tokens, API keys, signing keys, passwords, or private environment files in source control.

## Commit discipline

Before committing:

1. Inspect `git status` and the full diff.
2. Confirm all changed files are within the intended Android/shared-backend scope.
3. Preserve unrelated work from other contributors.
4. Run the checks above.
5. Use a descriptive commit message.
6. Push normally and inspect the resulting GitHub Actions run.
7. Do not describe an implementation as verified unless the relevant test actually ran and passed.

## CI and release truth

A successful Dart analyzer or Flutter test suite does not prove that the Android APK compiles. The Android Gradle build, APK signature verification, checksum generation, artifact upload, installation smoke test, and physical-device checks are separate gates.

Use these statuses in reports:

- `VERIFIED`: tested with real evidence.
- `IMPLEMENTED — VERIFICATION PENDING`: code exists but the relevant test has not run.
- `BLOCKED`: missing hardware, credentials, service, or permissions.
- `NOT SUPPORTED`: the platform or hardware cannot provide the claimed behavior.
