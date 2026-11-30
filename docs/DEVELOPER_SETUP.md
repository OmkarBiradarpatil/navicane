# NAVICANE — Developer & Contributor Setup Guide

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §10  
**Document Version:** 1.0.0  
**Software Budget:** **₹0 (Pure Open-Source Stack)**

---

## 1. System Requirements & Prerequisites

| Subsystem | Required Tool / Runtime | Minimum Version | Zero-Cost License |
| :--- | :--- | :---: | :--- |
| **Backend API** | Python | 3.12+ / 3.13 | Python Software License (PSF) |
| **Database** | PostgreSQL | 16+ (or local SQLite for dev) | PostgreSQL Open License |
| **Broker / Cache** | Redis | 7.0+ (or in-process fallback) | BSD-3-Clause / RSALv2 free |
| **Distributed Jobs** | Celery | 5.3+ | BSD-3-Clause |
| **Frontend Web** | Node.js & npm | Node 20+, npm 10+ | MIT / Node.js License |
| **Containerization**| Docker & Docker Compose | Docker Engine 24+ | Apache 2.0 / Free Community |
| **Firmware** | PlatformIO CLI / MinGW g++ | Core 6.1+ / C++14 | Apache 2.0 / GPL |
| **Android** | JDK 17+ / Android SDK | API 34 (Target) / API 26 (Min) | Apache 2.0 / Google SDK Terms |
| **iOS** | macOS / Xcode 15+ / Swift | Swift 5.9+ | Apple / Swift Open Source |

---

## 2. Repository Directory Structure

```text
NAVICANE/
├── backend/                  # FastAPI 2.0 backend, SQLAlchemy, Alembic, Celery
│   ├── alembic/              # Database schema migrations (0001 - 0004)
│   ├── app/                  # Application core, API routers, models, Telegram
│   │   ├── api/v1/           # 26 REST API endpoints
│   │   ├── core/             # Configuration, security, rate limiting, audit
│   │   ├── db/               # SQLAlchemy models and session engine
│   │   ├── events/           # Hardware BLE event adapter (adapter.py)
│   │   ├── jobs/             # Celery worker tasks and scheduler
│   │   ├── sos/              # SOS state machine and transition engine
│   │   └── telegram/         # Telegram Bot dispatcher, client, and handlers
│   └── tests/                # Pytest integration and unit test suite
├── firmware/                 # ESP32 C++ firmware (PlatformIO / Arduino-ESP32)
│   ├── include/navicane/     # Modular headers (sensors, BLE, alerts, HAL)
│   ├── src/                  # Firmware main loop
│   └── test/                 # Native C++ unit tests (test_phase2a - test_phase4)
├── mobile/                   # Native companion mobile applications
│   ├── android/              # Native Kotlin Jetpack Compose companion app
│   └── ios/                  # Native Swift CoreBluetooth / SwiftUI companion app
├── src/                      # React / Vite Edge Web Monitoring Companion
│   ├── components/           # UI elements (Radar, telemetry visualizers)
│   └── services/             # Web Bluetooth client
├── docs/                     # Authoritative system documentation
└── docker-compose.yml        # Zero-cost local multi-service container stack
```

---

## 3. Local Environment Setup

### 3.1 Cloning the Repository
```bash
git clone https://github.com/OmkarBiradarpatil/navicane.git
cd navicane
git checkout feature/phases-6-10
```

### 3.2 Backend Setup
```bash
cd backend
python -m venv .venv

# On Linux/macOS:
source .venv/bin/activate
# On Windows PowerShell:
.\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
cp .env.example .env

# Run database migrations
alembic upgrade head

# Start API server in development mode
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
Open API docs at: `http://localhost:8000/docs`

### 3.3 Frontend Web Setup
```bash
# In repository root:
npm install
npm run dev
```
Open Web Dashboard at: `http://localhost:5173`

---

## 4. Zero-Cost Docker Compose Deployment

To boot the complete containerized stack (PostgreSQL + Redis + FastAPI + Celery Worker):

```bash
# From repository root:
docker compose up -d --build

# View container logs:
docker compose logs -f backend worker

# Check service health:
docker compose ps
```

Health endpoint: `http://localhost:8000/api/v1/health`

---

## 5. Running the Complete Test Suites

### 5.1 Backend Test Suite (Pytest)
```bash
cd backend
python -m pytest tests/ -v
```

### 5.2 Native C++ Firmware Tests (MinGW g++)
```bash
g++ -std=c++14 -I firmware/include firmware/test/test_phase2a.cpp -o test_phase2a && ./test_phase2a
g++ -std=c++14 -I firmware/include firmware/test/test_phase2b.cpp -o test_phase2b && ./test_phase2b
g++ -std=c++14 -I firmware/include firmware/test/test_phase2c.cpp -o test_phase2c && ./test_phase2c
g++ -std=c++14 -I firmware/include firmware/test/test_phase3.cpp -o test_phase3 && ./test_phase3
g++ -std=c++14 -I firmware/include firmware/test/test_phase4.cpp -o test_phase4 && ./test_phase4
```

### 5.3 Frontend Unit Tests & Build Check
```bash
node tests/unit/test-ble-telemetry.mjs
npm run build
```

### 5.4 Android Unit Tests (Gradle)
```bash
cd mobile/android
./gradlew testDebugUnitTest
```

---

## 6. Database Operations & Backups

Safe, timestamped backup and isolated restore verification:
```bash
# Create timestamped backup:
python scripts/db_ops.py backup --db-url "postgresql+psycopg://navicane:navicane@localhost:5432/navicane"

# Verify backup integrity in isolated sandbox:
python scripts/db_ops.py verify --backup-dir ./backups
```
