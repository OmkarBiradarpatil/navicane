# NAVICANE — Frontend & Backend Integration Architecture

## 1. System Architecture Overview

NAVICANE connects a React single-page application (built with Vite) to a FastAPI Python backend, persistent PostgreSQL database, Redis caching and rate-limiting tier, and the Telegram Bot API (`@NavicaneCareBot`).

```
+-------------------------------------------------------------+
|                      React Frontend                         |
|  - AppHeader & TabBar (5-Destination Application Shell)      |
|  - Virtual Device Lab (Simulated Sensor & SOS Event Source) |
|  - Canonical API Client (src/services/apiClient.js)        |
+-------------------------------------------------------------+
                               |
                               | Authenticated REST / JSON (JWT)
                               v
+-------------------------------------------------------------+
|                     FastAPI Backend                         |
|  - /api/v1/auth/* (Registration, Login, Demo-Login, Refresh)|
|  - /api/v1/devices/* (Pairing, Telemetry Ingestion, Status) |
|  - /api/v1/caregivers/* (Invitations, Relationships)        |
|  - /api/v1/sos/* (SOS Creation, State Machine, Location)    |
|  - /api/v1/telegram/* (Token Generation, Status, Unlinking) |
+-------------------------------------------------------------+
                               |
       +-----------------------+-----------------------+
       |                                               |
       v                                               v
+-----------------------------+         +-----------------------------+
|     PostgreSQL Database     |         |     Redis Rate Limiter      |
|  - users, devices           |         |  - Sliding-window Limiter   |
|  - caregiver_relationships  |         |  - Celery Broker Queue      |
|  - sos_sessions, locations  |         +-----------------------------+
|  - notification_deliveries  |                        |
|  - telegram_links & tokens  |                        v
+-----------------------------+         +-----------------------------+
                                        |   Telegram Bot Dispatcher   |
                                        |  - @NavicaneCareBot         |
                                        |  - polling.py / webhook     |
                                        |  - Inline keyboards         |
                                        +-----------------------------+
```

---

## 2. Authentication & Session Lifecycles

1. **Authentication Storage:** Access tokens, refresh tokens, and user identities are stored in `localStorage['navicane.auth.v1']`.
2. **Transparent Refresh Flow:**
   - When a protected API request encounters an HTTP 401, `apiClient.js` automatically invokes `POST /api/v1/auth/refresh` using the stored refresh token.
   - Upon successful rotation, the new token pair is persisted and the failed request is replayed transparently without interrupting the user.
3. **Session Expiry & IDOR Defense:**
   - If refresh fails or tokens are revoked, the UI displays `AuthRecoveryCard` prompting re-authentication.
   - Object-level ownership checks prevent users from accessing or modifying devices, caregivers, or SOS sessions belonging to other accounts.

---

## 3. SOS State Machine & Safety Invariants

The backend is the sole authoritative state machine for emergency management:

1. **SOS Lifecycle:**
   `IDLE` $\rightarrow$ `STARTING` $\rightarrow$ `ACTIVE` $\rightarrow$ `ACTIVE_WITH_DEGRADED_LOCATION` $\rightarrow$ `STOPPING` $\rightarrow$ `STOPPED`.
2. **Location Sharing Separation:**
   Stopping location sharing (`POST /api/v1/sos/{id}/stop`) transitions `sharing_status` to `STOPPED` and cancels all pending/future scheduled updates. **It does not resolve or erase the emergency session**, ensuring full auditability.
3. **Audit Trails:**
   Every login, registration, SOS trigger, caregiver invite, and Telegram link is logged in the `audit_events` table.
