# NAVICANE — Security, Privacy & Reliability Specification

**Authoritative Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.9  
**Related Documents:** [docs/THREAT_MODEL.md](file:///D:/Desktop/PROJECTS/Navicane/docs/THREAT_MODEL.md), [docs/FAILURE_MODE_TEST_MATRIX.md](file:///D:/Desktop/PROJECTS/Navicane/docs/FAILURE_MODE_TEST_MATRIX.md), [docs/DEFERRED_INTEGRATION_REGISTER.md](file:///D:/Desktop/PROJECTS/Navicane/docs/DEFERRED_INTEGRATION_REGISTER.md)

---

## 1. System Threat Model & Comprehensive Mitigations

| Threat Category | Vulnerability Target | Risk Description | Architectural & Production Mitigation |
| :--- | :--- | :--- | :--- |
| **Spoofed SOS Triggers** | BLE GATT / REST API | Malicious actor injecting fake emergency events. | Strictly separate `SOS_EVENT` Characteristic (`FE64`) from telemetry (`FE61`). REST API requires Bearer JWT auth + idempotent client event ID deduplication. |
| **Unauthorized Stop-Sharing** | Telegram Bot / REST API | Adversary prematurely halting caregiver tracking. | REST API derives stopper strictly from validated JWT claims (`current_user.id`). Telegram callback buttons verify Telegram chat & user ID against active SQL caregiver bindings. |
| **Location Data Leakage** | Location endpoints | Unauthorized third-party querying user GPS coordinates. | Strict IDOR checks (`is_authorized_for_user`). Only device owner or verified, active caregiver can retrieve location history. |
| **Credential & Secret Exposure** | Repositories / Client Bundles | Committing bot tokens, JWT secrets, or DB passwords. | Zero hardcoded secrets in repository. All credentials loaded strictly from environment variables. Strict pre-commit and automated checks. |
| **BLE Eavesdropping & Spoofing** | ESP32 GATT Server | Plaintext BLE telemetry without PIN or bonding. | Telemetry frames separated from SOS events; mobile client validates sequence counter. Hardware gate recommendation: enable LE Secure Connections with passkey pairing. |
| **Denial-of-Service / Replay** | FastAPI endpoints / Telegram | Flooding API with requests or replaying old webhooks. | Inbound payload limit capped at 1MB (`RequestSizeLimitMiddleware`). Redis/in-process sliding window rate limiting (30 req/min). Telegram `update_id` deduplication table. |

---

## 2. Authentication & Session Security (Hardened Phase 8)

- **Password Storage & Validation:** Passwords hashed with `hashlib.scrypt` (N=16384, r=8, p=1, dklen=64) using cryptographically random 16-byte hex salts. Constant-time `hmac.compare_digest` prevents timing attacks. Registration enforces a minimum of 8 characters and at least two distinct character classes (uppercase, lowercase, digits, symbols).
- **Access Tokens:** Signed using HMAC-SHA256 (`create_access_token`) over base64url claims. Expiry enforced on every request. Production rejects weak or default secrets (`len(AUTH_SECRET_KEY) >= 32`). User account status (`active`, `suspended`, `disabled`) is verified on every authenticated API call (`get_current_user`).
- **Refresh Token Lifecycle & Rotation:** Tokens are generated via `secrets.token_urlsafe(32)` and stored strictly as SHA-256 hashes (`token_hash`). Rotation is atomic via `UPDATE ... WHERE revoked_at IS NULL`. Replaying an already-used or revoked refresh token fails with HTTP `401`. Logout explicitly revokes the token. Suspended accounts cannot refresh tokens.
- **Frontend Storage Assessment:** Frontend tokens reside in `localStorage` under `navicane.auth.v1`. Access tokens are automatically refreshed upon `401` responses (`apiClient.js`). Full migration to HttpOnly `SameSite=Strict` cookies is tracked as deferred item **D-07** to maintain compatibility with mobile/relay clients.

---

## 3. Authorization & IDOR Defenses

- **Ownership Invariants:**
  - Devices can only be inspected by their owning user (`device.owner_user_id == current_user.id`).
  - SOS sessions and location history can only be queried by the session owner or an active accepted caregiver (`is_authorized_for_user`).
  - Cross-user attempts return HTTP `403 Forbidden` and log an audit event (`AUTHZ_DENIED`).
- **Immediate Revocation Effect:**
  - Revoking a caregiver relationship (`POST /api/v1/caregivers/{id}/revoke`) sets the status to `revoked`, marks all associated Telegram links as `REVOKED`, and instantly terminates access to SOS and location endpoints.
- **Automated Verification:** Verified in `backend/tests/test_phase8_security.py` (`test_idor_and_cross_user_authorization`).

---

## 4. Location Privacy & Retention Policies

- **Location Tracking Window:** Continuous location tracking occurs **only** during an active SOS session. Once stopped, tracking ceases immediately.
- **Location Availability Separation:** The system explicitly distinguishes `FRESH` (<= 120s), `STALE`, and `UNAVAILABLE` location data. Degraded location does not falsely resolve or cancel an emergency session.
- **Automated Data Retention & Cleanup:**
  - Implemented in `backend/app/core/cleanup.py`.
  - `cleanup_expired_location_records(db)`: Automatically deletes location records older than `location_retention_days` (default 90 days), **only for sessions where location sharing is STOPPED**. Active SOS locations are never pruned.
  - `cleanup_expired_telegram_tokens(db)`: Purges consumed/revoked Telegram link tokens older than `expired_token_cleanup_hours` (default 24 hours).
- **Log Redaction:** GPS coordinates, authorization tokens, passwords, and bot tokens are strictly excluded from JSON log formatters (`RequestCorrelationMiddleware`).

---

## 5. Telegram Bot Security (Phase 7 & 8)

- **Webhook Integrity:** Inbound webhook deliveries require header `X-Telegram-Bot-Api-Secret-Token` validated using constant-time `hmac.compare_digest`.
- **Deduplication:** Inbound `update_id` values are stored in `telegram_update_receipts` to prevent duplicate command processing.
- **Callback Query Authorization:** Every button action (`status:`, `location:`, `stop:`) verifies the sender's Telegram user ID and chat ID against active, unrevoked caregiver relationships in PostgreSQL.
- **Token Protection:** `TelegramBotClient` never outputs or logs the bot token.

---

## 6. Denial-of-Service & API Defense

- **Payload Size Limits:** `RequestSizeLimitMiddleware` inspects `Content-Length` and rejects any payload exceeding 1MB with HTTP `413 Payload Too Large`.
- **Observable Rate Limiting:** `RedisBackedRateLimiter` applies a 30 req/min sliding window rate limit. If Redis is unavailable, it gracefully degrades to an in-process sliding-window limiter and reports its degraded status via `GET /api/v1/health`.
- **CORS Protection:** Restricted to known origins (`localhost:5173`, `127.0.0.1:5173`, `localhost:4173`, `127.0.0.1:4173`, and `FRONTEND_ORIGIN`).

---

## 7. Zero-Cost Compliance

All security controls use free, open-source libraries: Python standard library (`hashlib`, `hmac`, `secrets`), Starlette middleware, SQLAlchemy ORM, and native Docker Compose configurations. No paid security services, commercial monitoring, or paid SaaS tools are introduced (₹0 software budget).
