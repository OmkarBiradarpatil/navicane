# NAVICANE SOS State Machine & 10-Minute Cadence Lifecycle

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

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

## 2. 10-Minute Cadence Rules

1. **Initial Dispatch ($T = 0$):**
   - Attempt instant GPS acquisition ($9\,\text{s}$ timeout).
   - If GPS succeeds: Send alert with Google Maps URL and accuracy.
   - If GPS fails: Send alert with `location_status: "UNAVAILABLE"` immediately (never delay the emergency notification waiting for GPS).
   - Schedule first cadence job at $T + 10\,\text{min}$.
2. **Recurring Dispatch ($T + 10\,\text{min}$, $T + 20\,\text{min}$, ...):**
   - Background worker wakes mobile app or checks latest position.
   - **Pre-dispatch Gate:** Check `session.status === ACTIVE`. If status is `STOPPING` or `STOPPED`, **drop job immediately without sending**.
   - Send Telegram message / SMS / Push update with fresh timestamped coordinates.
3. **Atomic Stop Invariant:**
   - Calling `/sos/{id}/stop` updates the database record inside an atomic transaction.
   - Any scheduled celery/queue worker encountering `STOPPED` exits with a no-op.
   - A stopped session can **never** send another notification to caregivers.
