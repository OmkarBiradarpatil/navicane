# NAVICANE — API Contract (`/api/v1/*`)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.5  
**OpenAPI Spec:** `backend/openapi.json` (served at `GET /api/v1/openapi.json`)  
**Implementation:** `backend/apiV1.js` (mounted in `relay/server.mjs`)

## Endpoints

| Method | Path | Auth | Status | Purpose |
|---|---|---|---|---|
| `GET` | `/api/v1/health` | Public | **Verified** (in-memory SQLite test) | DB migration count & API v1 health |
| `GET` | `/api/v1/openapi.json` | Public | **Verified** | OpenAPI 3.1 JSON specification |
| `POST` | `/api/v1/auth/register` | Public | **Verified** | Register `user` or `caregiver` account |
| `POST` | `/api/v1/auth/login` | Public | **Verified** | Authenticate & issue Bearer HMAC token |
| `GET` | `/api/v1/me` | Bearer | **Verified** | Return authenticated user profile |
| `POST` | `/api/v1/devices/pair` | Bearer | **Verified** | Register device identifier to owner |
| `GET` | `/api/v1/devices` | Bearer | **Verified** | List owner's paired devices |
| `GET` | `/api/v1/devices/{id}` | Bearer | **Verified** | Get device details (owner-only; `403` IDOR check) |
| `POST` | `/api/v1/devices/{id}/events` | Bearer | **Blocked** (`501`) | Hardware event ingestion — gated by Dev A frozen BLE/device event contract |
| `POST` | `/api/v1/caregivers/invitations` | Bearer | **Verified** | Invite caregiver by email |
| `POST` | `/api/v1/caregivers/invitations/{id}/accept` | Bearer | **Verified** | Accept invitation (email-matched) |
| `POST` | `/api/v1/caregivers/{id}/revoke` | Bearer | **Verified** | Revoke active caregiver relationship |
| `GET` | `/api/v1/caregivers` | Bearer | **Verified** | List active linked caregivers |
| `POST` | `/api/v1/sos` | Bearer | **Verified** | Create idempotent SOS session (`idempotencyKey`) & schedule 10-min job |
| `GET` | `/api/v1/sos/active` | Bearer | **Verified** | List active sessions for owner or linked caregiver |
| `GET` | `/api/v1/sos/{id}` | Bearer | **Verified** | Get session (owner or active linked caregiver; `403` otherwise) |
| `POST` | `/api/v1/sos/{id}/locations` | Bearer | **Verified** | Record location & update freshness (`409` if sharing stopped) |
| `POST` | `/api/v1/sos/{id}/stop` | Bearer | **Verified** | Atomic, idempotent stop; cancels pending/running `scheduled_jobs` |
| `GET` | `/api/v1/sos/{id}/locations` | Bearer | **Verified** | List recorded locations for authorized user/caregiver |
| `GET` | `/api/v1/sos/{id}/deliveries` | Bearer | **Verified** | List persisted `NotificationDelivery` records for authorized user/caregiver |
| `GET` | `/api/v1/audit` | Bearer | **Verified** | List audit events for authenticated actor |
