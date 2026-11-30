# NAVICANE — Incident Response & Operational Runbook (Phase 8)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.9  
**Purpose:** Standard operating procedures for identifying, containing, and remediating operational and security incidents.

---

## 1. Severity Classifications

- **SEV-1 (Critical):** Active SOS dispatch outage, unauthorized location disclosure, database/credential compromise, Telegram bot token leakage.
- **SEV-2 (High):** Redis outage resulting in in-memory degraded rate limiting, Celery worker task stall, caregiver invitation spoofing.
- **SEV-3 (Medium):** Isolated user authentication errors, degraded location accuracy from device GPS, non-emergency notification delays.

---

## 2. Playbooks for Common Incidents

### Playbook 1: Telegram Bot Token Leakage
1. **Detection:** Alert from automated secret scanning or report of unexpected bot activities.
2. **Immediate Containment:**
   - Open Telegram and message `@BotFather`.
   - Send `/revoke` and select the NAVICANE bot to immediately revoke the compromised token.
   - Request a `/token` to generate a new token.
3. **Remediation:**
   - Update `TELEGRAM_BOT_TOKEN` in the production environment secret store (or `backend/.env`).
   - Restart the backend and worker processes:
     ```bash
     docker compose restart backend worker
     ```
   - Invalidate any in-flight unverified Telegram linking tokens:
     ```sql
     UPDATE telegram_link_tokens SET status = 'REVOKED' WHERE status = 'LINK_PENDING';
     ```
4. **Verification:** Send `/status` from an authorized linked caregiver chat to confirm bot operates with the new token.

---

### Playbook 2: Suspected User Account Compromise
1. **Detection:** Anomaly report or audit log showing suspicious logins from unexpected IPs (`AUTH_LOGIN_FAILED` bursts followed by `USER_LOGGED_IN`).
2. **Immediate Containment:**
   - Suspend the user account to block all access and refresh token requests:
     ```sql
     UPDATE users SET account_status = 'suspended' WHERE id = '<compromised_user_id>';
     ```
   - Revoke all active refresh tokens for the user:
     ```sql
     UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = '<compromised_user_id>' AND revoked_at IS NULL;
     ```
3. **Remediation:**
   - Assist the user with password reset (`hash_password` scrypt algorithm).
   - Re-activate account status (`active`).
4. **Verification:** Confirm that requests using old tokens return HTTP `401` or `403`.

---

### Playbook 3: Stuck Location Sharing or Dispatch Loop
1. **Detection:** Scheduled job backlog growing, or caregiver receiving repeated location notifications after the user requested to stop.
2. **Immediate Containment:**
   - Execute an administrative stop on the session:
     ```sql
     UPDATE sos_sessions SET sharing_status = 'STOPPED', stopped_at = NOW() WHERE id = '<session_id>';
     UPDATE scheduled_jobs SET status = 'CANCELLED' WHERE session_id = '<session_id>' AND status IN ('PENDING', 'RUNNING');
     ```
3. **Remediation:**
   - Trigger worker lease recovery:
     ```bash
     # Celery recovery task or script
     python -c "from app.db.session import SessionLocal; from app.jobs.scheduler import recover_abandoned_jobs; db = SessionLocal(); print(recover_abandoned_jobs(db))"
     ```
4. **Verification:** Inspect `GET /api/v1/sos/{session_id}` to confirm `sharing_status: "STOPPED"` and `next_update_at: null`.

---

### Playbook 4: Redis Outage / Celery Worker Partition
1. **Detection:** `/api/v1/health` returns `"rate_limiter": {"mode": "degraded_in_memory"}`.
2. **Containment:** The system automatically falls back to in-process sliding-window rate limiting; no administrative intervention needed to maintain basic abuse controls.
3. **Remediation:**
   - Inspect Redis logs:
     ```bash
     docker compose logs redis
     ```
   - Restart Redis service:
     ```bash
     docker compose restart redis
     ```
4. **Verification:** `/api/v1/health` returns `"rate_limiter": {"mode": "redis"}`.

---

## 3. Post-Incident Review Requirements

For any SEV-1 or SEV-2 incident, an engineering post-mortem must be logged in `docs/security/` within 48 hours documenting:
- Root cause analysis (5 Whys).
- Timeline of events and detection latency.
- Customer/user impact (number of SOS sessions affected).
- Corrective actions and regression test cases added.
