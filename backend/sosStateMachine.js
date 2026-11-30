// Navicane Phase 6 — Persisted SOS Session & Location-Sharing State Machine
// Implements NAVICANE_Unified_Implementation_Plan_v1.1.md §5.4
import { randomUUID } from 'node:crypto'
import { writeAuditEvent } from './db.js'

const UPDATE_INTERVAL_MS = 10 * 60 * 1000 // 10-minute cadence per v1.1 §5.4
const FRESHNESS_THRESHOLD_MS = 2 * 60 * 1000 // 2 minutes

export function classifyLocation(loc, nowMs = Date.now()) {
  if (!loc || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') {
    return { valid: false, availability: 'UNAVAILABLE', freshness: 'UNAVAILABLE' }
  }
  if (loc.latitude < -90 || loc.latitude > 90 || loc.longitude < -180 || loc.longitude > 180) {
    throw Object.assign(new Error('Coordinates out of range.'), { statusCode: 400 })
  }
  const capturedMs = loc.capturedAt ? Date.parse(loc.capturedAt) : nowMs
  if (Number.isNaN(capturedMs)) {
    throw Object.assign(new Error('Invalid capturedAt timestamp.'), { statusCode: 400 })
  }
  const isFresh = nowMs - capturedMs <= FRESHNESS_THRESHOLD_MS
  return {
    valid: true,
    availability: isFresh ? 'AVAILABLE' : 'STALE',
    freshness: isFresh ? 'FRESH' : 'STALE',
    capturedAt: new Date(capturedMs).toISOString(),
  }
}

export function createSosSession(db, { userId, deviceId = null, triggerSource = 'api', idempotencyKey = null, initialLocation = null }) {
  if (idempotencyKey) {
    const existing = db.prepare('SELECT * FROM sos_sessions WHERE idempotency_key = ?').get(idempotencyKey)
    if (existing) return { created: false, session: existing }
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const nextUpdateIso = new Date(now.getTime() + UPDATE_INTERVAL_MS).toISOString()
  const sessionId = randomUUID()
  const locClass = classifyLocation(initialLocation, now.getTime())
  const emergencyStatus = locClass.freshness === 'FRESH' ? 'ACTIVE' : 'ACTIVE_WITH_DEGRADED_LOCATION'

  db.exec('BEGIN;')
  try {
    db.prepare(
      `INSERT INTO sos_sessions (
        id, user_id, device_id, trigger_source, idempotency_key,
        emergency_status, sharing_status, location_availability,
        started_at, next_update_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
    ).run(
      sessionId,
      userId,
      deviceId,
      triggerSource,
      idempotencyKey,
      emergencyStatus,
      locClass.availability,
      nowIso,
      nextUpdateIso
    )

    if (locClass.valid) {
      db.prepare(
        `INSERT INTO location_records (
          id, session_id, latitude, longitude, accuracy_meters, captured_at, received_at, source, freshness
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        sessionId,
        initialLocation.latitude,
        initialLocation.longitude,
        initialLocation.accuracyMeters ?? null,
        locClass.capturedAt,
        nowIso,
        initialLocation.source || 'phone_gps',
        locClass.freshness
      )
    }

    db.prepare(
      `INSERT INTO scheduled_jobs (id, session_id, job_type, run_at, status, attempts, created_at, updated_at)
       VALUES (?, ?, 'LOCATION_UPDATE', ?, 'PENDING', 0, ?, ?)`
    ).run(randomUUID(), sessionId, nextUpdateIso, nowIso, nowIso)

    writeAuditEvent(db, {
      actorUserId: userId,
      entityType: 'sos_session',
      entityId: sessionId,
      action: 'SOS_SESSION_CREATED',
      metadata: { triggerSource, emergencyStatus, locationAvailability: locClass.availability },
    })

    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }

  const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(sessionId)
  return { created: true, session }
}

export function recordSosLocation(db, { sessionId, actorUserId, location }) {
  const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(sessionId)
  if (!session) throw Object.assign(new Error('SOS session not found.'), { statusCode: 404 })
  if (session.sharing_status !== 'ACTIVE') {
    throw Object.assign(new Error('Location sharing is stopped for this session.'), { statusCode: 409 })
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const locClass = classifyLocation(location, now.getTime())
  if (!locClass.valid) {
    throw Object.assign(new Error('Valid latitude and longitude are required.'), { statusCode: 400 })
  }

  const nextStatus = locClass.freshness === 'FRESH' ? 'ACTIVE' : 'ACTIVE_WITH_DEGRADED_LOCATION'
  const recordId = randomUUID()

  db.exec('BEGIN;')
  try {
    db.prepare(
      `INSERT INTO location_records (
        id, session_id, latitude, longitude, accuracy_meters, captured_at, received_at, source, freshness
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      recordId,
      sessionId,
      location.latitude,
      location.longitude,
      location.accuracyMeters ?? null,
      locClass.capturedAt,
      nowIso,
      location.source || 'phone_gps',
      locClass.freshness
    )

    db.prepare(
      `UPDATE sos_sessions SET emergency_status = ?, location_availability = ? WHERE id = ?`
    ).run(nextStatus, locClass.availability, sessionId)

    writeAuditEvent(db, {
      actorUserId,
      entityType: 'sos_session',
      entityId: sessionId,
      action: 'SOS_LOCATION_RECORDED',
      metadata: { recordId, freshness: locClass.freshness },
    })

    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }

  return db.prepare('SELECT * FROM location_records WHERE id = ?').get(recordId)
}

export function stopLocationSharing(db, { sessionId, actorUserId }) {
  const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(sessionId)
  if (!session) throw Object.assign(new Error('SOS session not found.'), { statusCode: 404 })
  if (session.sharing_status === 'STOPPED') {
    return { alreadyStopped: true, session }
  }

  const nowIso = new Date().toISOString()
  db.exec('BEGIN;')
  try {
    db.prepare(
      `UPDATE sos_sessions
       SET emergency_status = 'STOPPED',
           sharing_status = 'STOPPED',
           stopped_at = ?,
           stopped_by_user_id = ?,
           next_update_at = NULL
       WHERE id = ?`
    ).run(nowIso, actorUserId, sessionId)

    db.prepare(
      `UPDATE scheduled_jobs
       SET status = 'CANCELLED', updated_at = ?
       WHERE session_id = ? AND status = 'PENDING'`
    ).run(nowIso, sessionId)

    writeAuditEvent(db, {
      actorUserId,
      entityType: 'sos_session',
      entityId: sessionId,
      action: 'SOS_SHARING_STOPPED',
      metadata: { stoppedAt: nowIso },
    })

    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }

  return {
    alreadyStopped: false,
    session: db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(sessionId),
  }
}

// Pre-send race guard: every scheduled job must re-check session & sharing state before sending.
export function canDispatchScheduledUpdate(db, sessionId) {
  const session = db.prepare('SELECT sharing_status, stopped_at FROM sos_sessions WHERE id = ?').get(sessionId)
  return Boolean(session && session.sharing_status === 'ACTIVE' && !session.stopped_at)
}
