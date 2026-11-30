-- NAVICANE Phase 6 Initial Schema (Migration 001)
-- Compatible with SQLite (node:sqlite) for local/dev and portable to PostgreSQL.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'caregiver')),
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_identifier TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT 'Navicane Device',
  pairing_status TEXT NOT NULL DEFAULT 'paired' CHECK (pairing_status IN ('paired', 'revoked')),
  firmware_version TEXT DEFAULT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS caregiver_invitations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caregiver_email TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS caregiver_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caregiver_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, caregiver_user_id)
);

CREATE TABLE IF NOT EXISTS sos_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
  trigger_source TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  emergency_status TEXT NOT NULL CHECK (
    emergency_status IN ('IDLE', 'STARTING', 'ACTIVE', 'ACTIVE_WITH_DEGRADED_LOCATION', 'STOPPING', 'STOPPED')
  ),
  sharing_status TEXT NOT NULL CHECK (sharing_status IN ('ACTIVE', 'STOPPED')),
  location_availability TEXT NOT NULL CHECK (location_availability IN ('AVAILABLE', 'STALE', 'UNAVAILABLE')),
  started_at TEXT NOT NULL,
  stopped_at TEXT DEFAULT NULL,
  stopped_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  next_update_at TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS location_records (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sos_sessions(id) ON DELETE CASCADE,
  latitude REAL,
  longitude REAL,
  accuracy_meters REAL,
  captured_at TEXT,
  received_at TEXT NOT NULL,
  source TEXT NOT NULL,
  freshness TEXT NOT NULL CHECK (freshness IN ('FRESH', 'STALE', 'UNAVAILABLE'))
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sos_sessions(id) ON DELETE CASCADE,
  caregiver_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sos_sessions(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  run_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_caregiver_links_user ON caregiver_links(user_id, status);
CREATE INDEX IF NOT EXISTS idx_caregiver_links_cg ON caregiver_links(caregiver_user_id, status);
CREATE INDEX IF NOT EXISTS idx_sos_user_sharing ON sos_sessions(user_id, sharing_status);
CREATE INDEX IF NOT EXISTS idx_locations_session ON location_records(session_id, received_at);
CREATE INDEX IF NOT EXISTS idx_jobs_pending ON scheduled_jobs(status, run_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_id);
