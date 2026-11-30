# NAVICANE Backend API Contract Specification

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Authentication & Security Headers

All requests to protected endpoints must supply a Bearer JWT:
```http
Authorization: Bearer <access_token>
Content-Type: application/json
```

---

## 2. Core API Surface (`/api/v1`)

### 2.1 User & Device Management

#### `POST /api/v1/auth/register`
* **Request:**
  ```json
  { "email": "user@example.com", "password": "SecurePassword123!", "name": "Jane Doe", "role": "user" }
  ```
* **Response (201 Created):**
  ```json
  { "ok": true, "user": { "id": "usr_9918", "email": "user@example.com", "role": "user" }, "token": "jwt_token..." }
  ```

#### `POST /api/v1/devices/pair`
* **Request:**
  ```json
  { "deviceUuid": "NVCN-E4A2", "bluetoothMac": "24:6F:28:XX:XX:XX", "label": "Jane's Smart Cane" }
  ```
* **Response (200 OK):**
  ```json
  { "ok": true, "device": { "id": "dev_0102", "deviceUuid": "NVCN-E4A2", "pairedAt": "2026-11-30T10:00:00Z" } }
  ```

---

### 2.2 Emergency SOS Lifecycle

#### `POST /api/v1/sos`
* **Request:**
  ```json
  {
    "deviceUuid": "NVCN-E4A2",
    "eventId": "550e8400-e29b-41d4-a716-446655440000",
    "sequence": 104,
    "triggerType": "PHYSICAL_BUTTON",
    "location": {
      "latitude": 12.971598,
      "longitude": 77.594562,
      "accuracyMeters": 8.5,
      "capturedAt": "2026-11-30T10:00:00Z",
      "status": "FRESH"
    }
  }
  ```
* **Response (201 Created):**
  ```json
  {
    "ok": true,
    "sessionId": "sos_sess_7741",
    "status": "ACTIVE",
    "nextCadenceUpdateScheduled": "2026-11-30T10:10:00Z"
  }
  ```

#### `POST /api/v1/sos/{sessionId}/locations`
* **Purpose:** Scheduled 10-minute location stream or mobile GPS position updates.
* **Request:**
  ```json
  {
    "latitude": 12.972100,
    "longitude": 77.595200,
    "accuracyMeters": 6.2,
    "capturedAt": "2026-11-30T10:10:00Z",
    "status": "FRESH"
  }
  ```
* **Response (200 OK):**
  ```json
  { "ok": true, "delivered": true, "sessionActive": true }
  ```

#### `POST /api/v1/sos/{sessionId}/stop`
* **Purpose:** Authorized termination of location sharing (via Telegram or Caregiver Web Dashboard).
* **Request:**
  ```json
  {
    "stoppedBy": "caregiver_usr_123",
    "reason": "Caregiver arrived and confirmed safety"
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "ok": true,
    "sessionId": "sos_sess_7741",
    "status": "STOPPED",
    "stoppedAt": "2026-11-30T10:14:22Z"
  }
  ```
* **Critical Requirement:** Stops the background queue immediately. No scheduled updates can be dispatched once committed to the database.
