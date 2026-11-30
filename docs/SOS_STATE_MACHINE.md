# NAVICANE — SOS Session & Location-Sharing State Machine

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §5.4  
**Implementation:** `backend/sosStateMachine.js`, `backend/migrations/001_initial_schema.sql`

## States

- `emergency_status`: `IDLE` | `STARTING` | `ACTIVE` | `ACTIVE_WITH_DEGRADED_LOCATION` | `STOPPING` | `STOPPED`
- `sharing_status`: `ACTIVE` | `STOPPED`
- `location_availability`: `AVAILABLE` | `STALE` | `UNAVAILABLE`

## Key Invariants (Implemented & Tested)

1. **Idempotent Creation:** `createSosSession` checks `idempotency_key` before inserting; repeated deliveries return the existing session without creating duplicates.
2. **Degraded Location Handling:** If initial location is missing or older than 120 seconds, the session starts in `ACTIVE_WITH_DEGRADED_LOCATION` rather than failing or presenting stale coordinates as live.
3. **Atomic & Idempotent Stop:** `stopLocationSharing` runs inside a SQLite transaction, sets `sharing_status = 'STOPPED'` and `next_update_at = NULL`, and updates all `PENDING` `scheduled_jobs` for that session to `CANCELLED`. Re-calling stop returns `alreadyStopped: true`.
4. **Pre-Send Race Guard:** `canDispatchScheduledUpdate(db, sessionId)` re-verifies `sharing_status === 'ACTIVE' && !stopped_at` immediately before dispatching any scheduled update.
