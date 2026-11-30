# NAVICANE — Authenticated Web Dashboard (Phase 7)

**Preserved Landing Page:** `src/features/sos/Welcome.jsx` (existing landing layout and auth entry preserved without redesign)  
**Dashboard Components:** `src/features/dashboard/`  
**API Client:** `src/services/apiClient.js`  
**Zero-Cost Maps:** Free external OpenStreetMap URLs (`https://www.openstreetmap.org/?mlat=<lat>&mlon=<lon>#map=16/<lat>/<lon>`)

---

## 1. Routes & Pages

| Route | Component | Backend Endpoints Used | Purpose |
|---|---|---|---|
| `/dashboard` | `Overview.jsx` | `GET /api/v1/dashboard/summary` | Account verification, active SOS summary, linked devices count, caregivers count, Telegram link counts |
| `/devices` | `Devices.jsx` | `GET /api/v1/devices`, `POST /api/v1/devices/pair` | Pair devices and inspect persisted device records; unavailable telemetry renders `Not reported` |
| `/caregivers` | `Caregivers.jsx` | `GET /api/v1/caregivers`, `GET /api/v1/caregivers/invitations/pending`, `POST /api/v1/caregivers/invitations`, `POST /api/v1/caregivers/invitations/{id}/accept`, `POST /api/v1/caregivers/{id}/revoke`, `GET /api/v1/telegram/status`, `POST /api/v1/telegram/link`, `POST /api/v1/telegram/unlink/{id}` | Manage caregiver invitations, active relationships, revocation, single-use Telegram link generation, and Telegram unlink |
| `/sos/live` | `ActiveSos.jsx` | `GET /api/v1/sos/active`, `POST /api/v1/sos`, `POST /api/v1/sos/{id}/locations`, `GET /api/v1/sos/{id}/locations`, `GET /api/v1/sos/{id}/deliveries`, `POST /api/v1/sos/{id}/stop` | Trigger SOS, submit real browser geolocation if granted, inspect `FRESH`/`STALE`/`UNAVAILABLE` location state, inspect delivery statuses, and confirm Stop Location Sharing |
| `/locations` | `LocationHistory.jsx` | `GET /api/v1/sos/history`, `GET /api/v1/sos/{id}/locations` | Inspect paginated location history across SOS sessions and open OpenStreetMap links |
| `/deliveries` | `Deliveries.jsx` | `GET /api/v1/deliveries` | Inspect `INITIAL_SOS` and `LOCATION_UPDATE` notification deliveries (`PENDING`, `SENT`, `FAILED`, `CANCELLED`) |
| `/profile` | `Profile.jsx` | `GET /api/v1/me`, `POST /api/v1/auth/logout` | View authenticated account details, active backend URL, and revoke session on sign-out |

Legacy caregiver route `/caregiver` (`src/features/caregiver/CaregiverDashboard.jsx`) renders `Overview`.  
`src/features/sos/Home.jsx` preserves existing local prototype controls and includes an **Open Live Backend Console** entry to `/dashboard`.

---

## 2. State Truth & Sync Guarantees

- **No Fake Fallbacks:** `apiClient.js` never returns fabricated devices, SOS sessions, deliveries, or coordinates when `/api/v1/*` calls fail.
- **Automatic Refresh Token Rotation:** On HTTP `401`, `apiClient.js` exchanges the persisted `refresh_token` at `POST /api/v1/auth/refresh` once and updates `navicane.auth.v1` in `localStorage`.
- **Bounded Polling:** `Overview.jsx` and `ActiveSos.jsx` poll every `10,000 ms` only while `document.visibilityState === 'visible'` and clear timers cleanly on unmount.
- **Stale/Offline Visibility:** Failed refreshes render explicit warning banners (`Banner tone="warn"`) and `navigator.onLine === false` shows an explicit offline banner on `Overview.jsx`.

---

## 3. Accessibility Checklist Verified in Implementation

- Single top navigation landmark `<nav className="dash-nav" aria-label="NAVICANE Dashboard">`.
- `aria-current="page"` on the active dashboard tab and explicit `aria-label` on form fields and refresh icon buttons.
- High-contrast text status pills (`Pill`) rather than color-only emergency/freshness indicators.
- Keyboard `:focus-visible` outline styles in `src/styles/styles.css`.
- Mobile viewport (`412x915`) checked in `tests/e2e/verify-phase7-dashboard.mjs` with zero horizontal overflow (`scrollWidth <= innerWidth`).
