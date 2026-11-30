# NAVICANE — Shared Team Demo Environment Guide

## 1. Objective and Overview

To simplify development, testing, and stakeholder demonstrations, NAVICANE provides **one consistent, backend-backed demo environment** shared by the entire engineering and QA team.

- **No fake contacts:** Obsolete dummy contacts (Priya Sharma, Daniel Okafor, Mom) have been removed.
- **Genuine Backend Authentication:** Demo login issues authentic JWT access and refresh tokens signed with the backend's secret key.
- **Single Source of Truth:** Data is stored in the persistent PostgreSQL database (`navicane`).
- **Idempotency Guarantee:** Repeated demo logins never create duplicate users, relationships, or devices.

---

## 2. Shared Demo Account Records

| Record Type | Identifier / Email | Role / Name | Associated Hardware / Status |
| :--- | :--- | :--- | :--- |
| **Demo User** | `demo.user@navicane.test` | Cane User (`Demo Cane User`) | Device: `NAV-DEMO-001` (paired) |
| **Demo Caregiver** | `demo.caregiver@navicane.test` | Caregiver (`Demo Caregiver`) | Active relationship connecting to Demo User |
| **Demo Device** | `NAV-DEMO-001` | Navicane Smart Cane (Demo) | Status: `paired`, `last_seen_at` actively refreshed |
| **Caregiver Relationship** | ID: `044d8c2f-...` | Active Caregiver Link | Status: `active`, eligible for Telegram linking |

---

## 3. Shared Login Credentials

For team members wishing to log in manually via the standard `/auth/login` form:

- **Demo User Email:** `demo.user@navicane.test`
- **Demo Caregiver Email:** `demo.caregiver@navicane.test`
- **Shared Password:** `NavicaneDemo2026!`

---

## 4. One-Click Shared Demo Login Workflows

### Option A: From Welcome Screen
1. Navigate to `http://localhost:5173`.
2. Select whether you are testing as **Cane User** or **Caregiver** (toggle pill at top).
3. Click the green button: **"Shared Team Demo (Cane User / Caregiver)"**.
4. The frontend calls `POST /api/v1/auth/demo-login`, securely stores the token in `localStorage['navicane.auth.v1']`, and immediately directs you to `/home` or `/caregiver`.

### Option B: Support Modal
1. Click **Support** in the top navigation bar.
2. Click **"Try Safe Demo Mode"**.

### Option C: URL Parameter (Automation & CI)
- Access `http://localhost:5173/?demo=1` directly in any browser. The application automatically calls demo login and authenticates the session.

---

## 5. Multi-Teammate Concurrent Testing

Multiple teammates can test concurrently across independent browsers, laptops, or mobile viewports:
- Each browser session gets its own independent JWT access token and refresh token rotation.
- All teammates observe the shared state in the database.
- A simulated SOS triggered by Teammate A in the Virtual Device Lab is immediately visible on Teammate B's Caregiver Console or Overview Dashboard upon refresh/polling.
