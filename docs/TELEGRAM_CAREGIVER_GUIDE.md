# NAVICANE — Telegram Caregiver Guide

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.8  
**Implementation:** `backend/app/telegram/linking.py`, `backend/app/telegram/handlers.py`, `backend/app/telegram/formatter.py`

---

## 1. Linking Your Caregiver Account to Telegram

1. **Accept the Caregiver Invitation:** Sign into the NAVICANE web app as a caregiver, open `/caregivers`, and accept the user's invitation (`POST /api/v1/caregivers/invitations/{id}/accept`).
2. **Generate a Linking Code:** The cane user (or relationship owner) opens `/caregivers` in NAVICANE and selects **Generate Telegram Link** (`POST /api/v1/telegram/link`).
   - Codes are cryptographically random (`secrets.token_urlsafe(24)`), valid for `TELEGRAM_LINKING_TTL_MINUTES` (default `10` minutes), stored only as a SHA-256 hash (`telegram_link_tokens.token_hash`), and invalidated after one use or when a newer code is generated.
3. **Link in Telegram:**
   - Open the deep link `https://t.me/<TELEGRAM_BOT_USERNAME>?start=<code>` and press **Start**, **or**
   - Send `/start <code>` directly to the configured NAVICANE Telegram bot.
4. **Verify Link Status:** Refresh `/caregivers` in the web app (`GET /api/v1/telegram/status`) to confirm `LINKED`.

---

## 2. Supported Bot Commands

Every command (except initial `/start <token>`) verifies **both** the Telegram sender (`telegram_user_id`), the Telegram chat (`telegram_chat_id`), an active `TelegramLink` (`status == 'LINKED'`), and an active `CaregiverRelationship` (`status == 'active'`).

| Command | Purpose |
|---|---|
| `/start <token>` | Consumes single-use linking token atomically (`LINK_PENDING` -> `LINKED`) and binds your Telegram account & chat ID |
| `/help` | Shows supported commands and authorization rules |
| `/status` | Reports latest SOS session emergency state, sharing state, trigger source, and timestamp |
| `/location` | Reports latest recorded GPS location freshness (`FRESH` / `STALE`), coordinates, timestamp, and free OpenStreetMap link |
| `/stop` | Stops active SOS location sharing (`stop_location_sharing`) and cancels pending 10-minute scheduled updates |

---

## 3. Inline SOS Alert Controls

Initial SOS alerts (`INITIAL_SOS`) and scheduled updates (`LOCATION_UPDATE`) include inline action buttons built by `build_sos_inline_keyboard`:
- **View on OpenStreetMap** — Opens `https://www.openstreetmap.org/?mlat=<lat>&mlon=<lon>#map=16/<lat>/<lon>` (₹0, no API key) when a valid location exists.
- **Refresh Location** (`location:<session_id>`) — Fetches latest persisted backend coordinates and freshness.
- **SOS Status** (`status:<session_id>`) — Fetches current backend emergency & location-sharing state.
- **Stop Location Sharing** (`stop:<session_id>`) — Atomically stops location sharing, cancels future scheduled updates, notifies authorized links, and preserves the historical SOS record intact.

---

## 4. Unlinking & Revocation

- Owners or linked caregivers can unlink Telegram via **Unlink Telegram** in `/caregivers` (`POST /api/v1/telegram/unlink/{relationship_id}`).
- Revoking a caregiver relationship (`POST /api/v1/caregivers/{relationship_id}/revoke`) immediately runs `revoke_telegram_for_relationship`, setting any `TelegramLink` to `REVOKED` and revoking unused linking tokens.
- Immediately after revocation or unlink, all Telegram commands (`/status`, `/location`, `/stop`) and inline callbacks return unauthorized and no further SOS notifications are sent to that chat.
