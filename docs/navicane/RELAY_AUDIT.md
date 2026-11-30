# Backend Relay Audit (`relay/server.mjs`)

## Overview
`relay/server.mjs` is a dependency-free Node.js (`>=18`) HTTP and WebSocket server that bridges remote Wi-Fi/cellular hardware triggers to the browser app and dispatches emergency emails via Resend.

## Startup
```bash
TOKEN=changeme PORT=8787 node relay/server.mjs
```
No `npm install` is required inside `relay/`.

## Environment Variables
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP/WebSocket listening port |
| `TOKEN` | `changeme` | Shared secret checked via `?token=` query parameter |
| `RESEND_API_KEY` | `""` | Resend API key; if empty, email sending returns `email-not-configured` |
| `MAIL_FROM` | `OpenSOS <onboarding@resend.dev>` | Sender address for Resend |

## Endpoints
- `GET /health` → `200 { "ok": true, "email": boolean }`
- `GET /`, `/trigger`, `/alert` → `200 text/plain` usage instructions
- `POST /trigger?token=...` → Validates `TOKEN` (`401` on mismatch), reads JSON body (`deviceId`), broadcasts `{ type: 'sos', deviceId, at, id }` to all connected WebSocket clients, returns `{ ok: true, delivered }`.
- `POST /alert?token=...` → Validates `TOKEN` (`401` on mismatch), iterates `contacts` with `email`, sends via `https://api.resend.com/emails`, returns `{ ok: true, configured, delivered, total, results }`.
- `WS /subscribe?token=...` → Validates `TOKEN` on HTTP `upgrade` (`401 Unauthorized` on mismatch), performs SHA-1 WebSocket handshake, adds socket to `clients` `Set`.

## Limitations & Security Notes
- Token is passed in the URL query string (`?token=...`), which requires `https://` / `wss://` in production to prevent plaintext exposure and should be paired with rate limiting and reverse-proxy TLS (e.g. Cloudflare / Render).
- No built-in rate limiting, deduplication, or per-device token scoping.
- Resend free tier without a verified domain only allows sending from `onboarding@resend.dev` to the Resend account owner's email.
