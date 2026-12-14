# NAVICANE Android App — Repository Protection & Isolation Report

**Date:** 2026-12-14  
**Branch:** `feature/navicane-android-app`  
**Base Commit:** `acf74ff` (`feat(ble,firmware,voice): add Web Bluetooth manager, voice guidance & fall confirmation, intelligent alerts, and 3-position servo ground scanner`)  
**Repository:** `https://github.com/OmkarBiradarpatil/navicane` (Visibility: `public`)

---

## 1. Repository Audit

| Component | Path(s) | Status | Protection Rule |
| :--- | :--- | :--- | :--- |
| **Website / React PWA** | `src/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `public/`, `dist/` | Untouched | **DO NOT MODIFY** |
| **FastAPI Backend** | `backend/` (`app/main.py`, `app/api/v1/router.py`, `schemas.py`, `alembic.ini`, `requirements.txt`, `openapi.json`) | Untouched | **DO NOT MODIFY** |
| **ESP32 Firmware** | `firmware/` (`include/navicane/`, `arduino/NAVICANE_ESP32_FIRMWARE/`) | Untouched | **DO NOT MODIFY** |
| **Legacy Mobile Skeletons** | `mobile/android/`, `mobile/ios/` | Untouched | **DO NOT MODIFY** |
| **Existing Tests & Scripts** | `tests/`, `scripts/`, `relay/`, `dev-start.ps1`, `dev-stop.ps1` | Untouched | **DO NOT MODIFY** |
| **Existing CI Workflows** | `.github/workflows/auto-merge.yml`, `.github/workflows/deploy.yml` | Untouched | **DO NOT MODIFY** |
| **New Android App (Isolated)** | `mobile/android-app/` | **NEW** | All Android Flutter/Dart/Kotlin code lives here |
| **New Android CI/Release Workflow** | `.github/workflows/android-release.yml` | **NEW** | Isolated workflow for Android build & release |

## 2. Pre-Existing Uncommitted / Untracked Files Recorded

Before creating `feature/navicane-android-app`, `git status --short` reported:
- `?? mobile/android/.gradle/`
- `?? mobile/android/build/`

These pre-existing untracked Gradle cache/build directories in `mobile/android/` were preserved untouched and will not be staged or committed.

## 3. Environment & Tooling Audit

- **Local Java:** `17.0.13` (`java -version` verified)
- **Local Flutter SDK:** Not installed on this Windows workstation
- **Local Android SDK / ADB:** Not installed on this Windows workstation
- **GitHub Remote:** `origin` reachable (`https://github.com/OmkarBiradarpatil/navicane.git`), repository is **public**
- **CI Build Strategy:** Automated `flutter analyze`, `flutter test`, and `flutter build apk` execute on GitHub Actions (`ubuntu-latest`) via `.github/workflows/android-release.yml`.
