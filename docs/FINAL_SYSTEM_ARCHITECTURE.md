# NAVICANE — Final System Architecture Specification

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md`  
**Document Version:** 1.0.0 (Release Candidate)  
**Authors:** Principal Systems Architect & Senior Security Engineer  
**Classification:** Complete Cross-Developer Architectural Reference  

---

## 1. System-Wide Structural Architecture

NAVICANE operates across four distinct topological tiers: Physical Edge (ESP32 Cane), Mobile Companion Bridge (Android & iOS), Distributed Cloud Core (FastAPI, PostgreSQL, Redis, Celery), and Caregiver Interfaces (Telegram Bot & React Web App).

```mermaid
flowchart TD
    subgraph Cane ["Physical Edge: ESP32 Hardware Cane"]
        Sensors["4x HC-SR04 Transducers<br/>(Front, Left, Right, Down)"]
        Scheduler["Sequential Round-Robin<br/>50ms Non-Blocking Scheduler"]
        Decision["Environment Decision Engine<br/>Obstacle Zone & Wall Tracking"]
        Actuators["Local Feedback:<br/>Haptic Motor, Buzzer, LED"]
        BLE_Server["BLE GATT Server (FE60)<br/>Telemetry (FE61), SOS (FE64)"]
        Sensors --> Scheduler --> Decision --> Actuators
        Decision --> BLE_Server
    end

    subgraph Mobile ["Mobile Companion Tier (Android / iOS)"]
        BLE_Central["CoreBluetooth / Android BLE<br/>Monotonic Seq & Replay Filter"]
        Location["GPS Location Manager<br/>(Fresh / Stale / Unavailable)"]
        OfflineQueue["Durable Sandboxed Disk Queue<br/>(sos_offline_queue.json)"]
        ApiClient["Zero-Dependency HTTP Client<br/>(HttpURLConnection / URLSession)"]
        BLE_Central --> OfflineQueue
        Location --> OfflineQueue
        OfflineQueue --> ApiClient
    end

    subgraph Backend ["Distributed Backend & Cloud Core"]
        FastAPI["FastAPI REST Engine<br/>26 Endpoints, JWT, RBAC, IDOR"]
        EventAdapter["DeviceEventAdapter<br/>Deduplication & Boundary Guard"]
        DB[(PostgreSQL 16 Database<br/>Alembic Revisions 0001-0004)]
        RedisCache[(Redis 7 In-Memory<br/>Celery Broker & Rate Limiting)]
        CeleryWorker["Celery Worker Tasks<br/>Async Scheduler & Pre-Send Race Guard"]
        FastAPI --> EventAdapter
        FastAPI --> DB
        FastAPI --> RedisCache
        RedisCache --> CeleryWorker
        CeleryWorker --> DB
    end

    subgraph Caregiver ["Caregiver & Telemetry Interfaces"]
        TelegramBot["Telegram Bot Dispatcher<br/>(@NavicaneCaregiverBot)"]
        WebDashboard["React 18 / Vite Web App<br/>Radar & Caregiver Portal"]
        CeleryWorker --> TelegramBot
        FastAPI --> WebDashboard
    end

    BLE_Server -.->|BLE Notifications v1 JSON| BLE_Central
    ApiClient -->|TLS 1.3 / REST API| FastAPI
```

---

## 2. Emergency SOS & Location Sharing Lifecycle

A foundational architectural principle of NAVICANE is the decoupling of **Emergency Status** from **Location Sharing Status**:

```mermaid
stateDiagram-v2
    [*] --> IDLE

    state "Emergency Session Lifecycle" as EmergencyState {
        IDLE --> STARTING: Physical Button Press (>= 1.5s)
        STARTING --> ACTIVE: Session Created (GPS Fresh)
        STARTING --> ACTIVE_WITH_DEGRADED_LOCATION: Session Created (GPS Degraded/Stale)
        ACTIVE --> STOPPED: In-Person Physical All-Clear
        ACTIVE_WITH_DEGRADED_LOCATION --> STOPPED: In-Person Physical All-Clear
    }

    state "Location Sharing Lifecycle" as SharingState {
        [*] --> SHARING_ACTIVE: SOS Triggered
        SHARING_ACTIVE --> SHARING_ACTIVE: Periodic 10min Breadcrumb
        SHARING_ACTIVE --> SHARING_STOPPED: Caregiver / User Calls /sos/stop
        SHARING_STOPPED --> [*]: Cadence Cancelled; Subsequent Updates 409
    }
```

> **Authoritative Invariant:**  
> When a caregiver clicks `Stop Location Sharing`, `sharing_status` transitions to `STOPPED` and scheduled Celery cadence jobs are cancelled, but `emergency_status` **remains `ACTIVE`**. The emergency is not falsely marked resolved merely because battery-saving location sharing was halted.

---

## 3. End-to-End Emergency Dispatch Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User as Blind User
    participant Cane as ESP32 Cane
    participant Phone as Mobile Companion
    participant API as FastAPI Backend
    participant DB as PostgreSQL
    participant Worker as Celery Worker
    participant TG as Telegram Bot API
    actor Caregiver as Caregiver

    User->>Cane: Long-press SOS button (>= 1.5s)
    Cane->>Cane: Handle vibrates 3-pulse; buzzer warbles
    Cane->>Phone: BLE Notify FE64 (type: SOS_EVENT, seq: 101)
    Phone->>Phone: Acquire GPS fix (Lat/Lon)
    Phone->>Phone: Persist to sos_offline_queue.json
    Phone->>API: POST /api/v1/sos (Idempotency-Key: sos_101)
    API->>DB: INSERT sos_sessions (emergency: ACTIVE, sharing: ACTIVE)
    API-->>Phone: 201 Created (session_id: 9001)
    Phone->>Phone: Mark queue item DELIVERED_TO_BACKEND
    API->>Worker: Enqueue telegram_sos_broadcast(session_id: 9001)
    Worker->>DB: SELECT active caregiver Telegram links
    Worker->>TG: send_message(victim, battery, OpenStreetMap link, [Stop] button)
    TG-->>Caregiver: Displays urgent notification
    
    loop 10-Minute Cadence
        Worker->>DB: Check can_dispatch_scheduled_update()
        Worker->>TG: Stream updated coordinates
    end

    Caregiver->>TG: Click [Stop Location Sharing]
    TG->>API: Webhook / Callback POST /sos/9001/stop
    API->>DB: UPDATE sos_sessions SET sharing_status='STOPPED'
    API->>DB: UPDATE scheduled_jobs SET status='CANCELLED'
    API-->>TG: "Location sharing stopped. Emergency record remains active."
    
    Note over Phone,API: Subsequent location updates return 409 Conflict
```

---

## 4. Subsystem Component Responsibilities

### 4.1 Embedded Firmware (Developer A, Phases 1–4)
- **Modular Microkernel:** Built on PlatformIO and Arduino-ESP32 C++14.
- **Hardware Abstraction Layer (HAL):** Interfaces for ultrasonic transducers, PWM servos, piezoelectric buzzers, and vibration motors.
- **Sensor Intelligence:**
  - 3-sample median filter for acoustic spike suppression.
  - Multi-sensor non-blocking round-robin scheduler (50ms interval per channel).
  - Rate-of-closure calculation and dynamic obstacle zone classification.
  - Lateral wall tracking and doorway detection.
- **Local Fallback:** Obstacle alerts run locally on the ESP32 and never depend on mobile connectivity, internet, or cloud backend.

### 4.2 BLE Wire Protocol (Frozen Contract v1)
- **JSON Framing:** UTF-8 JSON over standard 128-bit UUIDs (`0000FExx-6E61-7669-6361-6E6500000000`).
- **Telemetry (`FE61`):** 4-channel distances (`cm`), quality codes (`OK`, `OOR`, `TO`, `FLT`), health codes (`OK`, `DEG`).
- **SOS Isolation (`FE64`):** Emergency triggers run over a dedicated characteristic; rejected if presented on telemetry endpoints.

### 4.3 Mobile Companion Layer (Phases 5 & 9)
- **Platform Implementations:** Native Android (Kotlin / Jetpack Compose) and iOS (Swift / SwiftUI).
- **Durable Disk Persistence:** `sos_offline_queue.json` stores unsent alerts in sandboxed storage; survives app process termination and reboots.
- **Zero-Cost Networking:** Android uses `HttpURLConnection`; iOS uses `URLSession` async/await. Zero commercial SDK dependencies.

### 4.4 Cloud Backend & Database (Developer B, Phases 6–8)
- **FastAPI Core:** Python 3.12+ async REST API with Pydantic v2 validation.
- **Database Architecture:** PostgreSQL 16 managed by Alembic migrations:
  - `0001_initial_core_schema`: Users, Devices, CaregiverRelationships, AuditEvents.
  - `0002_refresh_tokens_and_security`: Token families, scrypt hash storage, rate limits.
  - `0003_sos_and_resilient_jobs`: SOS sessions, location records, scheduled jobs, state transitions.
  - `0004_telegram_link`: Telegram user links, delivery tracking logs.
- **Security Boundaries:** Strict IDOR enforcement, single-use refresh token rotation with family revocation, sliding-window rate limiters, and privacy-preserving 30-day location data retention.

---

## 5. Failure Modes & Reliability Architecture

| Failure Scenario | System Reaction & Recovery Path |
| :--- | :--- |
| **Transducer Disconnect / Failure** | Sensor validator flags channel `FLT`/`DEG` after 3 consecutive failed reads; remaining 3 sensors continue scanning uninterrupted. |
| **Cellular Dead Zone at SOS Trigger** | Mobile app enqueues emergency in durable disk queue (`QUEUED_OFFLINE`); auto-retries with exponential backoff upon network restoration. |
| **GPS Unavailable (Underground/Elevator)** | Session created with status `ACTIVE_WITH_DEGRADED_LOCATION`; Telegram alert flags coordinates as unavailable and provides last-known fix. |
| **Celery Worker / Redis Crash** | Durable PostgreSQL scheduled jobs table tracks pending tasks; on reboot, startup recovery re-claims and executes un-dispatched jobs. |
| **Caregiver Halts Sharing During Dispatch Race** | Pre-send race guard checks database session status immediately before network socket write; transmission is aborted if sharing was stopped. |
| **Duplicate Button Press / Network Retry** | Monotonic sequence counters on BLE frames and unique idempotency keys on `POST /api/v1/sos` prevent duplicate emergency activations. |

---

## 6. Known Architectural Limitations

1. **Hardware Pinout Contradiction:** As documented in `docs/HARDWARE_INVENTORY.md` vs `hardware_profile.h`, physical pin assignments must be reconciled on the bench before flashing.
2. **Web Bluetooth Auto-Reconnect:** The Web Bluetooth API requires an explicit user gesture (`requestDevice()`) to establish connection; background re-connection is prohibited by browser security sandboxes.
3. **iOS Background Scanning:** Apple iOS throttles CoreBluetooth BLE central scanning when the companion app is suspended. Users must keep the app active in the background for continuous telemetry streaming.
