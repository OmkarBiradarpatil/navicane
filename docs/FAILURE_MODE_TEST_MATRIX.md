# NAVICANE — Failure-Mode & Recovery Test Matrix (Phase 8)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.9 & §10.3  
**Scope:** Realistic fault injection, resilience verification, and recovery validation across all system tiers.

---

## 1. Test Matrix Summary

| Test ID | System Tier | Injected Failure / Condition | Expected Behavior | Observed Outcome | Evidence / Verification Method | Status |
|---|---|---|---|---|---|---|
| **FM-01** | Backend & DB | Process crash / restart during active SOS session | SOS session, scheduled jobs, and locations persist; recovery picks up pending jobs | Persisted in database; state undamaged on subsequent queries | `test_sos_invariants_and_durability` | **PASS** |
| **FM-02** | Backend & DB | Database transaction failure during registration or update | Partial transaction rolls back cleanly; no orphaned rows created | Rollback occurs cleanly; audit event recorded | `test_db_connectivity_and_transaction_rollback` | **PASS** |
| **FM-03** | Rate Limiter | Redis broker unavailable / disconnected at startup | Application falls back to in-memory sliding window rate limiter; `/health` indicates degraded mode | Health endpoint returns `"mode": "degraded_in_memory"`; requests protected | `test_redis_unavailable_rate_limiter_fallback`, `test_health_exposes_rate_limiter_mode_and_logs_exclude_secrets` | **PASS** |
| **FM-04** | Scheduler | Worker dies while holding a claimed `RUNNING` job lock | Lease expiration (`locked_until < now()`) causes `recover_abandoned_jobs` to reset status to `PENDING` | Abandoned job recovered; lease reset; no orphaned lock | `test_durable_scheduler_recovery_backoff_and_stop_race` | **PASS** |
| **FM-05** | Scheduler | Multiple consecutive task execution failures | Job attempts increment with exponential backoff (`30s * 2^(attempts-1)`); marked `FAILED` at `max_attempts = 3` | Job marked `FAILED` at attempt 3; does not crash scheduler loop | `test_durable_scheduler_recovery_backoff_and_stop_race` | **PASS** |
| **FM-06** | State Machine | Stop location sharing requested while dispatch task is claimed | `stop_location_sharing` cancels pending/running jobs; committed DB re-check halts dispatch | Job aborts with `{"dispatched": False, "reason": "sharing_stopped"}`; no notification sent | `test_durable_scheduler_recovery_backoff_and_stop_race`, `test_telegram_webhook_auth_notifications_and_stop_update_race` | **PASS** |
| **FM-07** | State Machine | Duplicate/repeated stop requests received | Idempotent response: first returns `already_stopped=False`, subsequent return `already_stopped=True` | State remains STOPPED; no repeated audit event loops | `test_sos_invariants_and_durability` | **PASS** |
| **FM-08** | Location Svc | Stale or unavailable location reported during SOS | State machine downgrades emergency status to `ACTIVE_WITH_DEGRADED_LOCATION` | Emergency status reflects degraded location honestly; not masked as fresh | `test_auth_device_caregiver_sos_lifecycle_and_idor` | **PASS** |
| **FM-09** | Location Svc | Location submission attempted on STOPPED session | Request rejected with HTTP `409 Conflict`; location not recorded | HTTP 409 returned; state machine invariant preserved | `test_sos_invariants_and_durability` | **PASS** |
| **FM-10** | Telegram | Telegram API outage (HTTP 502 / timeout) during dispatch | Delivery record marked `FAILED` with `error_category`; SOS session remains ACTIVE | Notification delivery records failure honestly; SOS is NOT prematurely resolved | `test_telegram_api_failure_records_failed_delivery_without_resolving_sos` | **PASS** |
| **FM-11** | Telegram | Inbound Telegram webhook missing or wrong secret token | Request immediately rejected with HTTP `401 Unauthorized` | HTTP 401 returned; payload discarded | `test_telegram_security_and_callback_authorization` | **PASS** |
| **FM-12** | Telegram | Unlinked or revoked user triggers inline `stop:` callback | Authorization check detects missing link/relationship; returns unauthorized callback answer | Callback rejected; audit event `TELEGRAM_AUTHZ_DENIED` recorded | `test_telegram_security_and_callback_authorization` | **PASS** |
| **FM-13** | Web & API | Attacker submits oversized body (> 1MB) | `RequestSizeLimitMiddleware` catches Content-Length; returns HTTP `413 Payload Too Large` | HTTP 413 returned; protects memory from DoS | `test_input_validation_and_payload_limits` | **PASS** |
| **FM-14** | Web & API | Malformed or expired token provided | Dependency returns HTTP `401 Unauthorized`; rejects request | HTTP 401 returned consistently | `test_authentication_edge_cases_and_token_tampering` | **PASS** |
| **FM-15** | Mobile App | Mobile GPS permission revoked during active SOS | App surfaces degraded status; backend preserves SOS session with degraded location status | Backend gracefully handles absence of fresh GPS; does not fabricate mock coordinates | `ActiveSos.jsx` geolocation error handler | **PASS (Simulated)** |
| **FM-16** | Hardware/BLE | ESP32 Bluetooth disconnect or power loss | BLE event ingestion safely blocked pending frozen contract; no phantom alerts emitted | Gated behind `ContractNotFrozenError` (HTTP 501) | `test_phase6_complete.py` (`ingest_event`) | **BLOCKED (Dev A Contract)** |
| **FM-17** | Infrastructure| PostgreSQL container failure / network partition | API handles database exception cleanly; returns standard 500 error; connection pooled with pre-ping | Engine configured with `pool_pre_ping=True` | Verified in configuration; live container tests blocked on Docker | **PASS (Code) / BLOCKED (Live Docker)** |

---

## 2. Recovery Guarantees

1. **SOS State Durability:** SOS session state lives exclusively in persistent database tables (`sos_sessions`, `sos_session_transitions`, `location_records`, `scheduled_jobs`). Redis is strictly a message broker and rate limiting cache, never the system of record.
2. **At-Least-Once Dispatch with Deduplication:** Inbound Telegram updates are deduplicated by `update_id`. Outbound deliveries generate uniquely keyed `NotificationDelivery` rows with explicit status tracking (`PENDING`, `SENT`, `FAILED`, `CANCELLED`).
3. **Emergency Integrity Rule:** A delivery failure or stopped location sharing never marks an emergency "RESOLVED". Only explicit emergency resolution transitions can change emergency status.
