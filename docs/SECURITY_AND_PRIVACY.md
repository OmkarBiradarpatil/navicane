# NAVICANE — Security & Privacy (Phases 6–7)

- **PostgreSQL Enforcement:** `Settings` (`backend/app/core/config.py`) rejects non-PostgreSQL `DATABASE_URL` unless `ALLOW_SQLITE_FOR_TESTS=true` is explicitly set, and rejects weak/default `AUTH_SECRET_KEY` when `APP_ENV=production`.
- **Authentication:** `hashlib.scrypt` + `hmac.compare_digest` password verification; HMAC-SHA256 access tokens; DB-backed atomic rotating `refresh_tokens` (`UPDATE ... WHERE revoked_at IS NULL`) with `POST /api/v1/auth/logout` revocation; `account_status == 'active'` enforcement.
- **Authorization & IDOR:** Owner-only `devices`, `sos/{id}/locations` POST; owner or active-accepted-caregiver `sos/{id}`, `sos/{id}/stop`, `sos/{id}/deliveries`. Revocation via `POST /api/v1/caregivers/{id}/revoke` takes effect immediately and also calls `revoke_telegram_for_relationship`.
- **Telegram Linking & Bot Security (Phase 7):**
  - Linking codes are generated with `secrets.token_urlsafe(24)`, stored strictly as SHA-256 hashes in `telegram_link_tokens.token_hash`, expire after `TELEGRAM_LINKING_TTL_MINUTES`, and are consumed atomically (`status == 'LINK_PENDING' -> 'USED'`) to eliminate replay races.
  - Telegram webhooks require `X-Telegram-Bot-Api-Secret-Token` validated with `hmac.compare_digest`.
  - Inbound `update_id` values are deduplicated in `telegram_update_receipts`.
  - Every command (`/status`, `/location`, `/stop`) and inline callback validates Telegram sender user ID, Telegram chat ID, active `TelegramLink`, and active `CaregiverRelationship`.
  - `TelegramBotClient` never logs bot tokens or request URLs containing tokens.
- **CORS & Browser Security:** FastAPI `CORSMiddleware` explicitly allows localhost/127.0.0.1 Vite origins plus `FRONTEND_ORIGIN`.
- **Rate Limiting:** `RedisBackedRateLimiter` (`backend/app/core/rate_limit.py`) uses Redis `INCR`/`EXPIRE` when available and exposes its `mode` (`redis` or `degraded_in_memory`) in `GET /api/v1/health`.
- **Structured Logging & Audit:** `RequestCorrelationMiddleware` (`backend/app/core/logging.py`) logs JSON with `X-Request-ID` without logging passwords, tokens, or GPS coordinates. `audit_events` records security-sensitive actions including Telegram link/unlink/denial events.
- **Zero-Cost Policy:** 100% open-source software (₹0), official Telegram Bot API (free), and OpenStreetMap links (free).
