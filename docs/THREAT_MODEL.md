# NAVICANE — System-Wide Threat Model (Phase 8)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.9  
**Methodology:** STRIDE (Spoofing, Tampering, Repudiation, Information Disclosure, Denial of Service, Elevation of Privilege)  
**Scope:** Hardware/BLE boundary, Mobile, Backend (FastAPI, PostgreSQL, Redis, Celery), Telegram Bot API, and Web Application.

---

## 1. System Components & Trust Boundaries

```
[ ESP32 Smart Cane ]  <-- (BLE GATT - Dev A) -->  [ Mobile App / Browser Web Bluetooth ]
                                                            |
                                             (HTTPS / WSS / Bearer JWT)
                                                            v
[ Telegram Platform ]  <-- (HTTPS Webhook) -->  [ FastAPI Backend (/api/v1/*) ]
                                                            |
                                            +---------------+---------------+
                                            |                               |
                                    [ PostgreSQL 16 ]                 [ Redis 7 ]
                                    (Primary State)                 (Broker & RL)
                                                                            |
                                                                    [ Celery Worker ]
```

### Trust Boundaries:
1. **TB-1: Physical Cane to Mobile/Gateway (BLE):** Unauthenticated BLE RF boundary. Depends on GATT bonding and pairing contracts.
2. **TB-2: Client to Backend (HTTPS):** Public Internet. Web application and mobile apps communicate over TLS with Bearer HMAC tokens.
3. **TB-3: Telegram to Backend (HTTPS Webhook):** External third-party messaging platform. Secured via `X-Telegram-Bot-Api-Secret-Token` and update idempotency.
4. **TB-4: Application to Persistence/Broker (Internal Network):** Database and Redis connections bound strictly to `127.0.0.1` / container network.
5. **TB-5: Asynchronous Worker (Celery/Redis):** Asynchronous task execution boundary where workers re-validate authoritative database state.

---

## 2. Threat Analysis by Category (STRIDE)

| Threat ID | Category | Component & Boundary | Threat Scenario | Existing / Implemented Control | Severity | Status |
|---|---|---|---|---|---|---|
| **TH-01** | Spoofing | Web Auth (TB-2) | Attacker signs up with target email or brute-forces passwords. | `hashlib.scrypt` password hashing with unique 16-byte salt; constant-time `hmac.compare_digest`; Redis-backed IP rate limiter (`30 req/min`) on `/auth/login` and `/auth/register`. | High | Mitigated |
| **TH-02** | Spoofing | Telegram Webhook (TB-3) | Attacker crafts fake webhook POSTs to inject forged caregiver actions or fake messages. | Constant-time `hmac.compare_digest` verification of `X-Telegram-Bot-Api-Secret-Token`; requests without secret rejected with HTTP `401`. | Critical | Mitigated |
| **TH-03** | Tampering | Tokens (TB-2) | Attacker alters claims in access token (e.g. changing `sub` or `role`). | HMAC-SHA256 signature verification over base64url-encoded claims; invalid signatures rejected (401); production requires `len(AUTH_SECRET_KEY) >= 32`. | Critical | Mitigated |
| **TH-04** | Tampering | Refresh Token (TB-2) | Attacker replays an intercepted or used refresh token to maintain persistence. | Atomic refresh token rotation; tokens stored only as SHA-256 hashes (`token_hash`); single-use enforced via `UPDATE ... WHERE revoked_at IS NULL`; replay attempts return 401. | High | Mitigated |
| **TH-05** | Repudiation | SOS & Caregiver Actions | User or caregiver denies triggering SOS, stopping sharing, or unlinking. | Every security-critical transition and auth action records an immutable row in `audit_events` and `sos_session_transitions` with actor ID, timestamp, and metadata. | Medium | Mitigated |
| **TH-06** | Information Disclosure | Location Privacy (TB-2, TB-3) | Attacker intercepts or accesses raw GPS coordinates without authorization. | IDOR checks on `/sos/{id}/locations` and `/sos/{id}` enforce ownership or active caregiver relationship; logs redact coordinates; OpenStreetMap links only sent to authorized Telegram chats. | Critical | Mitigated |
| **TH-07** | Information Disclosure | Secrets Leakage | Bot token or DB passwords exposed via logs, error responses, or frontend bundles. | `TelegramBotClient` never logs bot token; `RequestCorrelationMiddleware` outputs sanitized JSON logs; Vite frontend bundle contains only `VITE_` prefixed public config; production mode hides stack traces. | Critical | Mitigated |
| **TH-08** | Denial of Service | API Flooding (TB-2) | Malicious actor floods auth or SOS endpoints with large payloads or high request rates. | `RequestSizeLimitMiddleware` enforces strict 1MB payload ceiling (413); `RedisBackedRateLimiter` applies sliding-window request limits (30 req/min) with in-memory graceful fallback. | High | Mitigated |
| **TH-09** | Denial of Service | Telegram Duplicate Updates (TB-3) | Network re-transmissions of webhook deliveries trigger multiple notifications or state loops. | `TelegramUpdateReceipt` table tracks inbound `update_id`; duplicates are identified idempotently and acknowledged without re-execution. | Medium | Mitigated |
| **TH-10** | Elevation of Privilege | IDOR on Device & SOS (TB-2) | Authenticated User A supplies User B's `device_id` or `session_id` to read or control resources. | Explicit server-side ownership checks (`device.owner_user_id == current_user.id`) and relationship checks (`is_authorized_for_user`); tested in `test_phase8_security.py`. | Critical | Mitigated |
| **TH-11** | Elevation of Privilege | Caregiver Revocation Bypass | Revoked caregiver attempts to continue receiving location updates or query history. | Caregiver revocation (`POST /caregivers/{id}/revoke`) sets relationship to `revoked`, immediately cascades revocation to `telegram_links`, and halts location access instantly. | High | Mitigated |
| **TH-12** | Tampering / DoS | Stop/Update Race Condition | Stop request arrives concurrently with a scheduled 10-minute location dispatch task. | `stop_location_sharing` atomically cancels pending/running jobs; `process_claimed_job` re-checks committed DB `sharing_status == 'ACTIVE'` before any Telegram dispatch or re-scheduling. | High | Mitigated |
| **TH-13** | Spoofing | Device Event Ingestion (TB-1) | Rogue actor attempts to post simulated hardware events to `/devices/{id}/events`. | Gated behind `ContractNotFrozenError` (HTTP 501); cannot be invoked as production functionality until Dev A freezes hardware identity & cryptographic GATT bonding contract. | Medium | Blocked (Dev A) |
| **TH-14** | Information Disclosure | Database Exposure (TB-4) | Public internet access to PostgreSQL or Redis instances. | `docker-compose.yml` binds PostgreSQL (`5432`) and Redis (`6379`) exclusively to loopback interface `127.0.0.1`; `restart: unless-stopped` configured. | High | Mitigated |
| **TH-15** | Tampering | Telegram Callback Forgery (TB-3) | Attacker crafts inline keyboard callback (`stop:<session_id>`) from arbitrary Telegram account. | `process_telegram_update` verifies both `telegram_user_id` and `telegram_chat_id` against active `TelegramLink` and active `CaregiverRelationship`; unlinked senders rejected. | Critical | Mitigated |

---

## 3. Residual Risks & Next Actions

1. **Host-Level Infrastructure Verification:** Local host lacks Docker/PostgreSQL/Redis packages; runtime skip-locked concurrency tests verified on SQLite fallback with PostgreSQL integration tests ready for containerized host.
2. **Developer A Hardware Contract:** BLE encryption, PIN bonding, and event signing remain pending until Developer A freezes the hardware contract (`docs/BLE_PROTOCOL.md`).
3. **Live BotFather Token:** Automated suite uses validated `FakeTelegramClient` stubs; live Telegram delivery (`P7-31`) pending user provisioning of BotFather token.
