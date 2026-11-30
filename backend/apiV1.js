// Navicane Phase 6 — Versioned /api/v1/* HTTP Router & Authorization Layer
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeAuditEvent } from './db.js'
import { createSosSession, recordSosLocation, stopLocationSharing } from './sosStateMachine.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OPENAPI_PATH = join(__dirname, 'openapi.json')

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const derived = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

export function signToken(user, secret) {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name || '',
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    })
  ).toString('base64url')
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyToken(token, secret) {
  const [payload, sig] = String(token || '').split('.')
  if (!payload || !sig) return null
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!data.exp || data.exp < Date.now()) return null
    return data
  } catch {
    return null
  }
}

export function isAuthorizedForUser(db, targetUserId, actorUserId) {
  if (targetUserId === actorUserId) return true
  const link = db
    .prepare(
      `SELECT id FROM caregiver_links
       WHERE user_id = ? AND caregiver_user_id = ? AND status = 'active'`
    )
    .get(targetUserId, actorUserId)
  return Boolean(link)
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  res.end(JSON.stringify(body))
}

export function createApiV1Handler({ db, authSecret, readBody }) {
  return async function handleApiV1(req, res) {
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname

    if (req.method === 'GET' && path === '/api/v1/health') {
      const row = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get()
      return json(res, 200, { ok: true, apiVersion: 'v1', migrationsApplied: row.count })
    }

    if (req.method === 'GET' && path === '/api/v1/openapi.json') {
      const spec = readFileSync(OPENAPI_PATH, 'utf8')
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
      return res.end(spec)
    }

    // --- Auth ---
    if (req.method === 'POST' && path === '/api/v1/auth/register') {
      const body = await readBody(req)
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      const role = body.role === 'caregiver' ? 'caregiver' : 'user'
      const name = String(body.name || '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { ok: false, error: 'Valid email is required.' })
      if (password.length < 8) return json(res, 400, { ok: false, error: 'Password must be at least 8 characters.' })
      if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
        return json(res, 409, { ok: false, error: 'Account already exists.' })
      }
      const id = randomUUID()
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO users (id, email, password_hash, role, name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, email, hashPassword(password), role, name, now, now)
      writeAuditEvent(db, { actorUserId: id, entityType: 'user', entityId: id, action: 'USER_REGISTERED', metadata: { role } })
      const user = { id, email, role, name }
      return json(res, 201, { ok: true, token: signToken(user, authSecret), user })
    }

    if (req.method === 'POST' && path === '/api/v1/auth/login') {
      const body = await readBody(req)
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
      if (!user || !verifyPassword(password, user.password_hash)) {
        return json(res, 401, { ok: false, error: 'Invalid email or password.' })
      }
      const safeUser = { id: user.id, email: user.email, role: user.role, name: user.name }
      writeAuditEvent(db, { actorUserId: user.id, entityType: 'user', entityId: user.id, action: 'USER_LOGGED_IN' })
      return json(res, 200, { ok: true, token: signToken(safeUser, authSecret), user: safeUser })
    }

    // All remaining /api/v1/* endpoints require Bearer token
    const authHeader = req.headers.authorization || ''
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const claims = verifyToken(bearer, authSecret)
    if (!claims) return json(res, 401, { ok: false, error: 'Authentication required.' })

    const actor = db.prepare('SELECT id, email, role, name, created_at FROM users WHERE id = ?').get(claims.sub)
    if (!actor) return json(res, 401, { ok: false, error: 'Invalid session user.' })

    if (req.method === 'GET' && path === '/api/v1/me') {
      return json(res, 200, { ok: true, user: actor })
    }

    // --- Devices ---
    if (req.method === 'POST' && path === '/api/v1/devices/pair') {
      const body = await readBody(req)
      const deviceIdentifier = String(body.deviceIdentifier || '').trim()
      const label = String(body.label || 'Navicane Device').trim()
      if (!deviceIdentifier) return json(res, 400, { ok: false, error: 'deviceIdentifier is required.' })
      const existing = db.prepare('SELECT * FROM devices WHERE device_identifier = ?').get(deviceIdentifier)
      if (existing) {
        if (existing.owner_user_id !== actor.id) {
          return json(res, 403, { ok: false, error: 'Device is owned by another user.' })
        }
        return json(res, 200, { ok: true, device: existing })
      }
      const id = randomUUID()
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO devices (id, owner_user_id, device_identifier, label, pairing_status, created_at)
         VALUES (?, ?, ?, ?, 'paired', ?)`
      ).run(id, actor.id, deviceIdentifier, label, now)
      writeAuditEvent(db, { actorUserId: actor.id, entityType: 'device', entityId: id, action: 'DEVICE_PAIRED' })
      return json(res, 201, { ok: true, device: db.prepare('SELECT * FROM devices WHERE id = ?').get(id) })
    }

    if (req.method === 'GET' && path === '/api/v1/devices') {
      const devices = db.prepare('SELECT * FROM devices WHERE owner_user_id = ?').all(actor.id)
      return json(res, 200, { ok: true, devices })
    }

    // Contract-gated hardware event ingestion stub (Dev A Phase 1-5 contract required)
    if (req.method === 'POST' && /^\/api\/v1\/devices\/[^/]+\/events$/.test(path)) {
      return json(res, 501, {
        ok: false,
        error: 'Blocked: Hardware device event ingestion requires frozen Dev A BLE/device event contract.',
      })
    }

    // --- Caregivers ---
    if (req.method === 'POST' && path === '/api/v1/caregivers/invitations') {
      const body = await readBody(req)
      const caregiverEmail = String(body.caregiverEmail || '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(caregiverEmail)) {
        return json(res, 400, { ok: false, error: 'Valid caregiverEmail is required.' })
      }
      const id = randomUUID()
      const inviteCode = randomBytes(4).toString('hex').toUpperCase()
      const now = new Date()
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()
      db.prepare(
        `INSERT INTO caregiver_invitations (id, user_id, caregiver_email, invite_code, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`
      ).run(id, actor.id, caregiverEmail, inviteCode, expiresAt, now.toISOString())
      writeAuditEvent(db, { actorUserId: actor.id, entityType: 'caregiver_invitation', entityId: id, action: 'CAREGIVER_INVITED' })
      return json(res, 201, { ok: true, invitation: db.prepare('SELECT * FROM caregiver_invitations WHERE id = ?').get(id) })
    }

    const acceptMatch = path.match(/^\/api\/v1\/caregivers\/invitations\/([^/]+)\/accept$/)
    if (req.method === 'POST' && acceptMatch) {
      const inv = db.prepare('SELECT * FROM caregiver_invitations WHERE id = ?').get(acceptMatch[1])
      if (!inv) return json(res, 404, { ok: false, error: 'Invitation not found.' })
      if (inv.caregiver_email !== actor.email) return json(res, 403, { ok: false, error: 'Invitation belongs to another email.' })
      if (inv.status !== 'pending' || Date.parse(inv.expires_at) < Date.now()) {
        return json(res, 409, { ok: false, error: 'Invitation is no longer valid.' })
      }
      const nowIso = new Date().toISOString()
      db.exec('BEGIN;')
      try {
        db.prepare(`UPDATE caregiver_invitations SET status = 'accepted' WHERE id = ?`).run(inv.id)
        db.prepare(
          `INSERT INTO caregiver_links (id, user_id, caregiver_user_id, status, created_at)
           VALUES (?, ?, ?, 'active', ?)
           ON CONFLICT(user_id, caregiver_user_id) DO UPDATE SET status = 'active'`
        ).run(randomUUID(), inv.user_id, actor.id, nowIso)
        writeAuditEvent(db, { actorUserId: actor.id, entityType: 'caregiver_link', entityId: inv.id, action: 'CAREGIVER_LINKED' })
        db.exec('COMMIT;')
      } catch (err) {
        db.exec('ROLLBACK;')
        throw err
      }
      return json(res, 200, { ok: true })
    }

    if (req.method === 'GET' && path === '/api/v1/caregivers') {
      const links = db
        .prepare(
          `SELECT cl.id, cl.status, cl.created_at, u.id AS caregiver_id, u.email, u.name
           FROM caregiver_links cl
           JOIN users u ON u.id = cl.caregiver_user_id
           WHERE cl.user_id = ? AND cl.status = 'active'`
        )
        .all(actor.id)
      return json(res, 200, { ok: true, caregivers: links })
    }

    // --- SOS Lifecycle ---
    if (req.method === 'POST' && path === '/api/v1/sos') {
      const body = await readBody(req)
      try {
        const resSos = createSosSession(db, {
          userId: actor.id,
          deviceId: body.deviceId || null,
          triggerSource: body.triggerSource || 'app',
          idempotencyKey: body.idempotencyKey || null,
          initialLocation: body.location || null,
        })
        return json(res, resSos.created ? 201 : 200, { ok: true, ...resSos })
      } catch (err) {
        return json(res, err.statusCode || 400, { ok: false, error: err.message })
      }
    }

    if (req.method === 'GET' && path === '/api/v1/sos/active') {
      const sessions = db
        .prepare(
          `SELECT s.* FROM sos_sessions s
           WHERE s.sharing_status = 'ACTIVE'
             AND (s.user_id = ? OR EXISTS (
               SELECT 1 FROM caregiver_links cl
               WHERE cl.user_id = s.user_id AND cl.caregiver_user_id = ? AND cl.status = 'active'
             ))
           ORDER BY s.started_at DESC`
        )
        .all(actor.id, actor.id)
      return json(res, 200, { ok: true, sessions })
    }

    const sosMatch = path.match(/^\/api\/v1\/sos\/([^/]+)$/)
    if (req.method === 'GET' && sosMatch) {
      const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(sosMatch[1])
      if (!session) return json(res, 404, { ok: false, error: 'SOS session not found.' })
      if (!isAuthorizedForUser(db, session.user_id, actor.id)) return json(res, 403, { ok: false, error: 'Forbidden.' })
      return json(res, 200, { ok: true, session })
    }

    const locMatch = path.match(/^\/api\/v1\/sos\/([^/]+)\/locations$/)
    if (locMatch) {
      const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(locMatch[1])
      if (!session) return json(res, 404, { ok: false, error: 'SOS session not found.' })
      if (req.method === 'POST') {
        if (session.user_id !== actor.id) return json(res, 403, { ok: false, error: 'Only session owner can submit locations.' })
        try {
          const record = recordSosLocation(db, { sessionId: session.id, actorUserId: actor.id, location: await readBody(req) })
          return json(res, 201, { ok: true, location: record })
        } catch (err) {
          return json(res, err.statusCode || 400, { ok: false, error: err.message })
        }
      }
      if (req.method === 'GET') {
        if (!isAuthorizedForUser(db, session.user_id, actor.id)) return json(res, 403, { ok: false, error: 'Forbidden.' })
        const locations = db.prepare('SELECT * FROM location_records WHERE session_id = ? ORDER BY received_at DESC').all(session.id)
        return json(res, 200, { ok: true, locations })
      }
    }

    const stopMatch = path.match(/^\/api\/v1\/sos\/([^/]+)\/stop$/)
    if (req.method === 'POST' && stopMatch) {
      const session = db.prepare('SELECT * FROM sos_sessions WHERE id = ?').get(stopMatch[1])
      if (!session) return json(res, 404, { ok: false, error: 'SOS session not found.' })
      if (!isAuthorizedForUser(db, session.user_id, actor.id)) return json(res, 403, { ok: false, error: 'Forbidden.' })
      const result = stopLocationSharing(db, { sessionId: session.id, actorUserId: actor.id })
      return json(res, 200, { ok: true, ...result })
    }

    if (req.method === 'GET' && path === '/api/v1/audit') {
      const events = db
        .prepare('SELECT * FROM audit_events WHERE actor_user_id = ? ORDER BY created_at DESC LIMIT 100')
        .all(actor.id)
      return json(res, 200, { ok: true, events })
    }

    return json(res, 404, { ok: false, error: 'Not found' })
  }
}
