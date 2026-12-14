# NAVICANE Android Release Guide

## Automated GitHub Actions Release

Workflow file: `.github/workflows/android-release.yml`

### Required GitHub Repository Secrets for Signed Release APKs

Configure these four secrets under **Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64`: Base64-encoded `.jks` / `.keystore` file
- `ANDROID_KEYSTORE_PASSWORD`: Keystore password
- `ANDROID_KEY_ALIAS`: Signing key alias
- `ANDROID_KEY_PASSWORD`: Key password

Never commit keystores or passwords to the repository.

### Creating a Public Release

1. Ensure all tests pass on `feature/navicane-android-app`.
2. Tag and push a release tag:
   ```bash
   git tag android-v1.0.0
   git push origin android-v1.0.0
   ```
3. GitHub Actions builds the APK, generates `SHA256SUMS.txt`, and publishes the asset to the public GitHub Releases page (`https://github.com/OmkarBiradarpatil/navicane/releases`).
