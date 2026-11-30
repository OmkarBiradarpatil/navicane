# NAVICANE — API Contract (`/api/v1/*`)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.5 & §8.8  
**OpenAPI Spec:** `backend/openapi.json` (served at `GET /api/v1/openapi.json`)  
**Implementation:** `backend/app/api/v1/router.py` (FastAPI)

## Endpoints

| Method | Path | Auth | Status | Purpose |
|---|---|---|---|---|
| `GET` | `/api/v1/health` | Public | **Verified** (isolated test DB) | DB health, API version & rate limiter mode |
| `GET` | `/api/v1/openapi.json` | Public | **Verified** | OpenAPI 3.1 JSON specification |
| `POST` | `/api/v1/auth/register` | Public | **Verified** | Register `user` or `caregiver` account |
| `POST` | `/api/v1/auth/login` | Public | **Verified** | Authenticate & issue access + refresh tokens |
| `POST` | `/api/v1/auth/refresh` | Public | **Verified** | Atomic refresh-token rotation |
| `POST` | `/api/v1/auth/logout` | Bearer | **Verified** | Revoke refresh tokens for session |
| `GET` | `/api/v1/me` | Bearer | **Verified** | Return authenticated user profile |
| `POST` | `/api/v1/devices/pair` | Bearer | **Verified** | Register device identifier to owner |
| `GET` | `/api/v1/devices` | Bearer | **Verified** | List owner's paired devices |
| `GET` | `/api/v1/devices/{device_id}` | Bearer | **Verified** | Get device details (owner-only; `403` IDOR check) |
| `POST` | `/api/v1/devices/{device_id}/events` | Bearer | **Blocked** (`501`) | Hardware event ingestion — gated by Dev A frozen BLE/device event contract |
| `POST` | `/api/v1/caregivers/invitations` | Bearer | **Verified** | Invite caregiver by email |
| `GET` | `/api/v1/caregivers/invitations/pending` | Bearer | **Verified** | List pending invitations for current user or caregiver |
| `POST` | `/api/v1/caregivers/invitations/{invitation_id}/accept` | Bearer | **Verified** | Accept invitation (email-matched) |
| `POST` | `/api/v1/caregivers/{relationship_id}/revoke` | Bearer | **Verified** | Revoke active caregiver relationship & linked Telegram state |
| `GET` | `/api/v1/caregivers` | Bearer | **Verified** | List active linked caregivers |
| `POST` | `/api/v1/sos` | Bearer | **Verified** | Create idempotent SOS session & enqueue initial deliveries + 10-min job |
| `GET` | `/api/v1/sos/history` | Bearer | **Verified** | List SOS sessions owned by or shared with the caller |
| `GET` | `/api/v1/sos/active` | Bearer | **Verified** | List active sessions for owner or linked caregiver |
| `GET` | `/api/v1/sos/{session_id}` | Bearer | **Verified** | Get session (owner or active linked caregiver; `403` otherwise) |
| `POST` | `/api/v1/sos/{session_id}/locations` | Bearer | **Verified** | Record location & update freshness (`409` if sharing stopped) |
| `GET` | `/api/v1/sos/{session_id}/locations` | Bearer | **Verified** | Paginated (`limit`, `offset`) recorded locations for authorized user/caregiver |
| `POST` | `/api/v1/sos/{session_id}/stop` | Bearer | **Verified** | Atomic, idempotent stop; cancels pending/running `scheduled_jobs` |
| `GET` | `/api/v1/sos/{session_id}/deliveries` | Bearer | **Verified** | List `NotificationDelivery` records for authorized user/caregiver |
| `GET` | `/api/v1/deliveries` | Bearer | **Verified** | List paginated (`limit`, `offset`) deliveries across authorized sessions |
| `POST` | `/api/v1/telegram/link` | Bearer | **Verified** | Issue single-use hashed Telegram linking token + deep link |
| `GET` | `/api/v1/telegram/status` | Bearer | **Verified** | Return caregiver Telegram link status & pending token expiry |
| `POST` | `/api/v1/telegram/unlink/{relationship_id}` | Bearer | **Verified** | Unlink active Telegram chat for relationship (owner or linked caregiver) |
| `POST` | `/api/v1/telegram/webhook` | Secret Header | **Verified** | Telegram webhook validated by `X-Telegram-Bot-Api-Secret-Token` (`hmac.compare_digest`) |
| `GET` | `/api/v1/dashboard/summary` | Bearer | **Verified** | Aggregated account, device, caregiver, active SOS & Telegram summary |
| `GET` | `/api/v1/audit` | Bearer | **Verified** | List audit events for authenticated actor |
