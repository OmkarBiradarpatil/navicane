# Location & SOS Emergency Workflow

## GPS Acquisition Rules

1. Checks `isLocationServiceEnabled()` and runtime foreground permission.
2. Detects `LocationAccuracyStatus.reduced` (approximate-only) and warns the user.
3. Acquires a fresh fix (`LocationAccuracy.high`, 12s timeout).
4. Marks fixes older than 2 minutes as `STALE` — never presents stale coordinates as fresh.
5. Never logs raw latitude/longitude in debug logs.

## SOS Lifecycle & Failure Handling

1. **Trigger:** Validated BLE `SOS_EVENT` or in-app SOS button.
2. **Idempotency:** Generates deterministic `idempotency_key` (`ble-<eventId>-<seq>` or timestamped app key).
3. **GPS Fallback:** If GPS is disabled, denied, or timed out, `POST /api/v1/sos` is still submitted with `location: null` so caregivers are alerted immediately.
4. **Offline Retry:** If network fails, the SOS enters `unconfirmedOfflineRetrying` and retries safely using the exact same `idempotency_key`. Never claims confirmed before HTTP 201.
5. **10-Minute Sharing:** While `sharing_status == "ACTIVE"`, consent is granted, and the app is in foreground, `SosCoordinator` checks `GET /api/v1/sos/{id}` before each 10-minute update. If a caregiver stops sharing, updates halt immediately.
