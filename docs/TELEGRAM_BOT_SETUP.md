# NAVICANE — Telegram Bot Setup Guide (Zero-Cost ₹0)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.8 (Phase 7)  
**Cost:** ₹0 (Official Telegram Bot API via `@BotFather` + OpenStreetMap coordinate links)

---

## 1. Create a Free Bot via `@BotFather`

1. Open Telegram and start a chat with `@BotFather`.
2. Send `/newbot` and follow the prompts for display name (e.g., `NAVICANE Alert Bot`) and username (must end with `bot`, e.g., `navicane_alerts_bot`).
3. Copy the HTTP API token provided by `@BotFather`.
4. **Never commit the bot token or webhook secret to Git.** Store them only in `backend/.env` or environment secrets.

---

## 2. Backend Environment Variables

Copy `backend/.env.example` to `backend/.env` and configure:

| Variable | Example / Default | Purpose |
|---|---|---|
| `TELEGRAM_ENABLED` | `true` (default `false`) | Enables real Telegram outbound dispatch via `TelegramBotClient` |
| `TELEGRAM_BOT_TOKEN` | *(from @BotFather)* | Telegram Bot API token; never logged by `TelegramBotClient` |
| `TELEGRAM_BOT_USERNAME` | `navicane_alerts_bot` | Used to build `https://t.me/<username>?start=<code>` deep links |
| `TELEGRAM_WEBHOOK_SECRET` | `openssl rand -hex 32` | Expected value of `X-Telegram-Bot-Api-Secret-Token` header on webhook requests |
| `TELEGRAM_WEBHOOK_URL` | `https://<domain>/api/v1/telegram/webhook` | Public HTTPS endpoint for Telegram webhook mode |
| `TELEGRAM_MODE` | `webhook` or `polling` | Operational mode (`webhook` for HTTPS servers, `polling` for local dev) |
| `TELEGRAM_LINKING_TTL_MINUTES` | `10` | Expiry window in minutes for single-use linking tokens |

---

## 3. Running Locally (Polling Mode — No Public URL Needed)

Telegram webhooks require HTTPS. For local development without exposing `localhost`:

1. Set `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN=<token>`, `TELEGRAM_BOT_USERNAME=<username>`, and `TELEGRAM_MODE=polling` in `backend/.env`.
2. Ensure Telegram has no conflicting webhook registered (`deleteWebhook` via Bot API).
3. Run the FastAPI backend (`uvicorn app.main:app`) and start the local polling runner from `backend/`:
   ```bash
   python -m app.telegram.polling
   ```
   `polling.py` long-polls `getUpdates` (`timeout=20`), passes updates through `process_telegram_update(...)` (using the same `update_id` idempotency and authorization checks as the webhook), and stops cleanly on `SIGINT` / `SIGTERM`.

---

## 4. Production / HTTPS Webhook Mode

1. Deploy FastAPI behind HTTPS and set `TELEGRAM_WEBHOOK_SECRET` to a cryptographically random string (`TELEGRAM_MODE=webhook`).
2. Register the webhook with Telegram's `setWebhook` endpoint passing `url=https://<host>/api/v1/telegram/webhook` and `secret_token=<TELEGRAM_WEBHOOK_SECRET>`.
3. `POST /api/v1/telegram/webhook` rejects requests missing or failing constant-time (`hmac.compare_digest`) validation against `X-Telegram-Bot-Api-Secret-Token` with HTTP `401`.
4. All duplicate retries carrying the same `update_id` are deduplicated in `telegram_update_receipts`.

---

## 5. Caregiver Linking & Bot Commands

### Linking Flow
1. Teammate authenticates using the **Shared Team Demo Login**.
2. Navigates to **Caregivers** (`/caregivers`).
3. Clicks **"Link Telegram"** on the active demo caregiver row (`demo.caregiver@navicane.test`).
4. The system issues a genuine single-use token and deep link:
   `https://t.me/NavicaneCareBot?start=<token>`
5. Opening this link in Telegram sends `/start <token>` to `@NavicaneCareBot`.
6. `polling.py` receives the update, verifies the SHA-256 token hash, confirms the relationship is active, binds the caregiver's Telegram `chat_id` and username, and replies:
   *"Your Telegram account is now linked as a caregiver for Demo Cane User."*

### Supported Bot Commands
- `/start` or `/start <token>`: Welcome message or link consumption.
- `/help`: Detailed command guide and emergency escalation steps.
- `/status`: Returns live active SOS and location-sharing status for linked cane users.
- `/location`: Returns latest reported coordinates with an interactive OpenStreetMap link.
- `/stop`: Stops location sharing for the active emergency session while preserving audit records.

---

## 6. Shared Demo Limitation Notice
The data model connects one Telegram chat per active `CaregiverRelationship`. In the single shared demo environment, the demo caregiver link is shared by the team. When one teammate links their Telegram account, alert broadcasts are directed to that account. Re-linking or unlinking is supported at any time via the Caregivers console.

