# NAVICANE Security & Privacy Specification

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Threat Model & Mitigations

| Threat | Vulnerability Target | Mitigation Implemented |
| :--- | :--- | :--- |
| **Spoofed SOS Triggers** | BLE GATT / Wi-Fi relay endpoint | Device-level pre-shared token or cryptographic nonce authentication. Wi-Fi relay requires `TOKEN` header. |
| **Unauthorized Stop-Sharing** | Telegram Bot / REST API | Caregiver identity must be bound to the specific user account via one-time cryptographically random invite code. Unverified Telegram users cannot query or stop sessions. |
| **Location Data Leakage** | Location history endpoints | Location points stored in database are tied to user ID and active emergency sessions. Access requires active Bearer JWT token with `caregiver` or `owner` scope. |
| **Credential Exposure** | Git commits / Client bundles | Zero hardcoded API keys in Git. All secrets (`RESEND_API_KEY`, `TOKEN`, `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`) loaded strictly from environment variables. |
| **Insecure Local Storage** | Web PWA localStorage | Sensitive session tokens stored with short expiration (24h). No plaintext passwords stored on device. |

---

## 2. Privacy & Data Retention Policy

1. **Location Tracking Window:** Continuous location tracking occurs **only** during an active SOS session. Once stopped, tracking ceases immediately.
2. **Data Retention:** Emergency location breadcrumbs are retained for 30 days for incident review, after which coordinates are purged or anonymized.
3. **User Consent:** The app explicitly informs the user during onboarding that location coordinates are shared with emergency contacts upon pressing the physical SOS button.
