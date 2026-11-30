# NAVICANE — Caregiver Guide

**Target Audience:** Family Members, Designated Guardians, and Professional Caregivers  
**Document Version:** 1.0.0  
**Platform Channels:** NAVICANE Caregiver Web Portal & Telegram Emergency Bot (`@NavicaneCaregiverBot`)

---

> [!IMPORTANT]
> **CRITICAL CAREGIVER OPERATIONAL INVARIANT**  
> In the NAVICANE emergency architecture, **stopping location sharing does NOT resolve the emergency.**  
> When you press "Stop Sharing", location updates cease to conserve victim phone battery and preserve privacy, but the emergency event remains open in the system audit log until safety is confirmed in person.

---

## 1. Caregiver Onboarding & Setup

### 1.1 Account Creation & Invitation Acceptance
1. You will receive an invitation email from the NAVICANE user (or register at the web portal).
2. Follow the secure link to register with your email address and a strong password.
3. Once logged in to the dashboard at `http://<domain>/login`, navigate to **Caregivers** to confirm your active relationship status.

### 1.2 Linking Your Telegram Account
To receive instant, real-time emergency notifications on your smartphone:
1. Open the Telegram app and start a conversation with the NAVICANE bot: `@NavicaneCaregiverBot` (or use the one-click linking URL from your web portal).
2. The bot will prompt: `Please send your 6-digit linking code`.
3. In the web portal under **Telegram Link**, click **Generate Linking Code**.
4. Send `/link <6-DIGIT-CODE>` to the bot.
5. The bot will respond: `Link confirmed! You are now subscribed to emergency alerts for [User Name].`

---

## 2. Emergency Alerts & Response Workflow

When the cane user triggers an SOS emergency:

```
🚨 NAVICANE EMERGENCY ALERT 🚨
Victim: Alice Smith
Device: Cane #01 (Battery: 82%)
Time: 2026-11-30 14:32:10 UTC
Status: ACTIVE EMERGENCY
Location: 18.520430, 73.856740 (Accuracy: ±8m, FRESH)

🗺️ View Live Location:
https://www.openstreetmap.org/?mlat=18.520430&mlon=73.856740#map=18/18.520430/73.856740

[Stop Location Sharing]
```

### 2.1 Understanding Location Freshness
- **FRESH:** Location acquired within the last 30 seconds with high GPS accuracy ($<\pm 15\,\text{m}$).
- **STALE:** Location was recorded earlier ($>30\,\text{seconds}$ ago), often due to weak GPS reception inside buildings.
- **UNAVAILABLE / DEGRADED:** GPS coordinates could not be acquired (e.g., inside an underground transit station). The alert still sounds, notifying you that the user pressed SOS, and includes their last known position.

### 2.2 Periodic Cadence Updates
As long as the emergency remains active and location sharing is enabled, the bot will stream updated location breadcrumbs every $10\,\text{minutes}$ (or whenever significant movement is detected).

---

## 3. Stopping Location Sharing

### What "Stop Location Sharing" Does:
- Immediately cancels all pending and scheduled 10-minute cadence location messages in Celery/Redis.
- Changes the database `sharing_status` from `ACTIVE` to `STOPPED`.
- Saves phone battery and cellular bandwidth on the victim's device.
- Rejects any subsequent location update submissions with HTTP 409 Conflict.

### What "Stop Location Sharing" Does NOT Do:
- It does **not** delete the emergency audit trail.
- It does **not** change `emergency_status` to `RESOLVED` (the emergency status remains `ACTIVE` for liability and safety tracking until cleared).

---

## 4. Caregiver Bot Commands Reference

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/status` | `/status` | Displays active emergency status, battery level, and location sharing state. |
| `/location` | `/location` | Requests the latest available coordinate link for the victim. |
| `/stop` | `/stop` | Halts location sharing for the active SOS session. |
| `/help` | `/help` | Displays command syntax and caregiver instructions. |

---

## 5. Security & Unauthorized Access Defense

- **IDOR Protection:** Only caregivers whose email addresses have been accepted by the cane user can link to the Telegram bot or view location coordinates.
- **Revocation:** If the user revokes your caregiver access, your Telegram link is immediately invalidated in the database, and callback buttons will return `Forbidden`.
- **Privacy Retention:** Detailed location history coordinates are automatically purged from active storage 30 days after session creation in compliance with GDPR and privacy standards.
