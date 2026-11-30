# NAVICANE — SOS Session & Location-Sharing State Machine

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §5.4  
**Implementation:** `backend/app/sos/state_machine.py`, `backend/alembic/versions/*`

---

## 1. State Diagram

```
                 ┌──────────────────┐
                 │       IDLE       │
                 └────────┬─────────┘
                          │ Authenticated SOS event (Physical button / App)
                          ▼
                 ┌──────────────────┐
                 │     STARTING     │
                 └────────┬─────────┘
                          │ Session persisted; initial location attempted
                          ▼
                 ┌──────────────────┐
        ┌───────►│      ACTIVE      │◄────────┐
        │        └────────┬─────────┘         │ Fresh location
        │                 │                   │ recovered
        │                 ├── Location fail   │
        │                 ▼                   │
        │        ┌──────────────────┐         │
        │        │ ACTIVE_DEGRADED  ├─────────┘
        │        │   (NO GPS)       │
        │        └────────┬─────────┘
        │                 │
        │ Authorized Stop │ Authorized Stop
        ▼                 ▼
  ┌───────────────────────────────┐
  │           STOPPING            │
  └───────────────┬───────────────┘
                  │ Invalidate scheduled queue tasks in Redis/DB
                  ▼
  ┌───────────────────────────────┐
  │            STOPPED            │
  └───────────────────────────────┘
```

---

## 2. Canonical Database State Attributes

- `emergency_status`: `IDLE` | `STARTING` | `ACTIVE` | `ACTIVE_WITH_DEGRADED_LOCATION` | `STOPPING` | `STOPPED`
- `sharing_status`: `ACTIVE` | `STOPPED`
- `location_availability`: `AVAILABLE` | `STALE` | `UNAVAILABLE`

---

## 3. Key Invariants (Implemented & Verified)

1. **Idempotent Creation:** `create_sos_session` checks `idempotency_key` before inserting; repeated deliveries return the existing session without creating duplicate emergency alerts.
2. **Degraded Location Handling:** If initial phone GPS location is missing or older than 120 seconds, the session transitions to `ACTIVE_WITH_DEGRADED_LOCATION` rather than failing or presenting stale coordinates as live. The emergency alert is never delayed waiting for a GPS lock.
3. **Atomic & Idempotent Stop:** `stop_location_sharing` executes within an ACID transaction, setting `sharing_status = 'STOPPED'` and `next_update_at = NULL`, and updating all `PENDING` `scheduled_jobs` for that session to `CANCELLED`. Calling stop repeatedly is idempotent and returns `already_stopped: true`.
4. **Pre-Send Race Guard:** `can_dispatch_scheduled_update(db, session_id)` checks `sharing_status == 'ACTIVE' and stopped_at is None` immediately before dispatching any cadence message to Telegram or webhooks. A stopped session can **never** send another notification to caregivers.

---

## 4. 10-Minute Cadence Rules

1. **Initial Dispatch ($T = 0$):**
   - Attempt instant GPS acquisition ($9\,\text{s}$ timeout).
   - If GPS succeeds: Send alert with OpenStreetMap / Google Maps URL and accuracy.
   - If GPS fails: Send alert with `location_status: "UNAVAILABLE"` immediately (never delay the emergency notification waiting for GPS).
   - Schedule first cadence job at $T + 10\,\text{min}$.
2. **Recurring Dispatch ($T + 10\,\text{min}$, $T + 20\,\text{min}$, ...):**
   - Background worker processes scheduled jobs from Redis / Celery / DB queue.
   - **Pre-dispatch Gate:** Check `session.sharing_status == ACTIVE`. If status is `STOPPING` or `STOPPED`, **drop job immediately without sending**.
   - Send Telegram message with fresh timestamped coordinates and inline Stop button.
3. **Authorized Termination:**
   - Authorized caregiver clicks `Stop Sharing` in Telegram or Dashboard.
   - Caller identity verified against active caregiver database record.
   - Background tasks cancelled immediately.
