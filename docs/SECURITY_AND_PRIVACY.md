# NAVICANE — Security & Privacy (Phase 6)

- **PostgreSQL Enforcement:** `Settings` (`backend/app/core/config.py`) rejects non-PostgreSQL `DATABASE_URL` unless `ALLOW_SQLITE_FOR_TESTS=true` is explicitly set, and rejects weak/default `AUTH_SECRET_KEY` when `APP_ENV=production`.
- **Authentication:** `hashlib.scrypt` + `hmac.compare_digest` password verification; HMAC-SHA256 access tokens; DB-backed atomic rotating `refresh_tokens` (`UPDATE ... WHERE revoked_at IS NULL`) with `POST /api/v1/auth/logout` revocation; `account_status == 'active'` enforcement.
- **Authorization & IDOR:** Owner-only `devices`, `sos/{id}/locations` POST; owner or active-accepted-caregiver `sos/{id}`, `sos/{id}/stop`, `sos/{id}/deliveries`. Revocation via `POST /api/v1/caregivers/{id}/revoke` takes effect immediately.
- **Rate Limiting:** `RedisBackedRateLimiter` (`backend/app/core/rate_limit.py`) uses Redis `INCR`/`EXPIRE` when available and exposes its `mode` (`redis` or `degraded_in_memory`) in `GET /api/v1/health`.
- **Structured Logging & Audit:** `RequestCorrelationMiddleware` (`backend/app/core/logging.py`) logs JSON with `X-Request-ID` without logging passwords, tokens, or GPS coordinates. `audit_events` records security-sensitive actions.
- **Zero-Cost Policy:** 100% open-source software (₹0).
