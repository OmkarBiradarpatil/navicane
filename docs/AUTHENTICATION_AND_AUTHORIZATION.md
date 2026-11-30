# NAVICANE — Authentication & Authorization

**Implementation:** `backend/app/core/security.py`, `backend/app/core/rate_limit.py`, `backend/app/auth/deps.py`, `backend/app/api/v1/router.py`

## Authentication
- **Password Hashing:** `hashlib.scrypt` (`n=16384, r=8, p=1, dklen=64`) with 16-byte random salt (`secrets.token_hex(16)`) and constant-time `hmac.compare_digest` verification. Plaintext passwords and `password_hash` are never returned or logged.
- **Session Tokens:** HMAC-SHA256 signed base64url tokens (`sub`, `email`, `role`, `exp`). Default expiry: `ACCESS_TOKEN_EXPIRE_MINUTES` (`10080` = 7 days). Verified via `get_current_user`.
- **Account Status Enforcement:** `login` and `get_current_user` reject `account_status != 'active'` with `403`.
- **Rate Limiting:** `SlidingWindowRateLimiter` (`30 req / 60s` per client IP) on `/api/v1/auth/register` and `/api/v1/auth/login` (`429` on excess). *Limitation:* single-process in-memory; multi-worker production deployments should back this with Redis.

## Authorization & IDOR Protection
- **Devices:** `GET /api/v1/devices/{id}` and `POST /api/v1/devices/pair` enforce `device.owner_user_id == current_user.id` (`403` + `AUTHZ_DENIED` audit event on mismatch).
- **Caregivers:** Invitations do not grant access until `POST /api/v1/caregivers/invitations/{id}/accept` is called by the invited email. Revoking via `POST /api/v1/caregivers/{relationship_id}/revoke` sets `status='revoked'`, `revoked_at`, records `CAREGIVER_REVOKED`, and immediately denies access (`403`).
- **Audit Events Recorded:** `USER_REGISTERED`, `USER_LOGGED_IN`, `AUTH_LOGIN_FAILED`, `DEVICE_PAIRED`, `CAREGIVER_INVITED`, `CAREGIVER_LINKED`, `CAREGIVER_REVOKED`, `AUTHZ_DENIED`.

## Pending Developer A Dependencies
- `POST /api/v1/devices/{id}/events` remains `501 Not Implemented` (`BLOCKED — DEVELOPER A CONTRACT PENDING`: BLE UUIDs, device identity format, event schema, and device auth semantics).
