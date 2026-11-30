import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { openDatabase, runMigrations } from '../../backend/db.js'
import { createApiV1Handler } from '../../backend/apiV1.js'
import { canDispatchScheduledUpdate } from '../../backend/sosStateMachine.js'

function readBody(req) {
  return new Promise((resolve) => {
    let b = ''
    req.on('data', (c) => { b += c })
    req.on('end', () => {
      try { resolve(JSON.parse(b || '{}')) } catch { resolve({}) }
    })
  })
}

async function setupTestServer() {
  const db = openDatabase(':memory:')
  runMigrations(db) // Verify idempotent second run
  const handler = createApiV1Handler({ db, authSecret: 'test-secret-key', readBody })
  const server = createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`
  return { db, server, baseUrl }
}

async function api(baseUrl, path, { method = 'GET', token = '', body } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json() }
}

test('Phase 6 API v1: health, openapi, auth, devices, caregivers, SOS state machine, and IDOR protection', async (t) => {
  const { db, server, baseUrl } = await setupTestServer()
  t.after(() => server.close())

  // 1. Health & OpenAPI
  const health = await api(baseUrl, '/api/v1/health')
  assert.equal(health.status, 200)
  assert.equal(health.data.ok, true)
  assert.equal(health.data.migrationsApplied, 1)

  const openapi = await api(baseUrl, '/api/v1/openapi.json')
  assert.equal(openapi.status, 200)
  assert.equal(openapi.data.openapi, '3.1.0')

  // 2. Unauthenticated rejection
  const unauthMe = await api(baseUrl, '/api/v1/me')
  assert.equal(unauthMe.status, 401)

  // 3. Register User, Caregiver, and Outsider
  const regUser = await api(baseUrl, '/api/v1/auth/register', {
    method: 'POST',
    body: { email: 'caneuser@navicane.test', password: 'Password123!', role: 'user', name: 'Asha' },
  })
  assert.equal(regUser.status, 201)
  const userToken = regUser.data.token

  const regCg = await api(baseUrl, '/api/v1/auth/register', {
    method: 'POST',
    body: { email: 'caregiver@navicane.test', password: 'Password123!', role: 'caregiver', name: 'Rohan' },
  })
  assert.equal(regCg.status, 201)
  const cgToken = regCg.data.token

  const regOutsider = await api(baseUrl, '/api/v1/auth/register', {
    method: 'POST',
    body: { email: 'outsider@navicane.test', password: 'Password123!', role: 'caregiver', name: 'Outsider' },
  })
  assert.equal(regOutsider.status, 201)
  const outsiderToken = regOutsider.data.token

  // 4. Device pairing & ownership check + contract-gated event stub
  const pair = await api(baseUrl, '/api/v1/devices/pair', {
    method: 'POST',
    token: userToken,
    body: { deviceIdentifier: 'cane-proto-01', label: 'Primary Cane' },
  })
  assert.equal(pair.status, 201)
  const deviceId = pair.data.device.id

  const stealDevice = await api(baseUrl, '/api/v1/devices/pair', {
    method: 'POST',
    token: outsiderToken,
    body: { deviceIdentifier: 'cane-proto-01' },
  })
  assert.equal(stealDevice.status, 403)

  const hwEventStub = await api(baseUrl, `/api/v1/devices/${deviceId}/events`, {
    method: 'POST',
    token: userToken,
    body: {},
  })
  assert.equal(hwEventStub.status, 501)

  // 5. Caregiver invitation & acceptance
  const invite = await api(baseUrl, '/api/v1/caregivers/invitations', {
    method: 'POST',
    token: userToken,
    body: { caregiverEmail: 'caregiver@navicane.test' },
  })
  assert.equal(invite.status, 201)

  const wrongAccept = await api(baseUrl, `/api/v1/caregivers/invitations/${invite.data.invitation.id}/accept`, {
    method: 'POST',
    token: outsiderToken,
  })
  assert.equal(wrongAccept.status, 403)

  const accept = await api(baseUrl, `/api/v1/caregivers/invitations/${invite.data.invitation.id}/accept`, {
    method: 'POST',
    token: cgToken,
  })
  assert.equal(accept.status, 200)

  // 6. SOS Creation + Idempotency + Degraded Location
  const sos1 = await api(baseUrl, '/api/v1/sos', {
    method: 'POST',
    token: userToken,
    body: { deviceId, triggerSource: 'app', idempotencyKey: 'evt-001' },
  })
  assert.equal(sos1.status, 201)
  assert.equal(sos1.data.session.emergency_status, 'ACTIVE_WITH_DEGRADED_LOCATION')
  assert.equal(sos1.data.session.sharing_status, 'ACTIVE')
  assert.equal(canDispatchScheduledUpdate(db, sos1.data.session.id), true)

  // Duplicate event with same idempotencyKey must not create a second session
  const sosDup = await api(baseUrl, '/api/v1/sos', {
    method: 'POST',
    token: userToken,
    body: { deviceId, triggerSource: 'app', idempotencyKey: 'evt-001' },
  })
  assert.equal(sosDup.status, 200)
  assert.equal(sosDup.data.created, false)
  assert.equal(sosDup.data.session.id, sos1.data.session.id)

  // 7. Submit fresh location -> transitions to ACTIVE
  const loc = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}/locations`, {
    method: 'POST',
    token: userToken,
    body: { latitude: 12.9716, longitude: 77.5946, accuracyMeters: 10, source: 'phone_gps' },
  })
  assert.equal(loc.status, 201)
  assert.equal(loc.data.location.freshness, 'FRESH')

  const getSos = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}`, { token: cgToken })
  assert.equal(getSos.status, 200)
  assert.equal(getSos.data.session.emergency_status, 'ACTIVE')

  // 8. IDOR: Outsider cannot view or stop session
  const outsiderRead = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}`, { token: outsiderToken })
  assert.equal(outsiderRead.status, 403)

  const outsiderStop = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}/stop`, {
    method: 'POST',
    token: outsiderToken,
  })
  assert.equal(outsiderStop.status, 403)

  // 9. Authorized caregiver stops sharing -> cancels pending jobs & blocks future dispatches
  const cgStop = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}/stop`, {
    method: 'POST',
    token: cgToken,
  })
  assert.equal(cgStop.status, 200)
  assert.equal(cgStop.data.alreadyStopped, false)
  assert.equal(cgStop.data.session.sharing_status, 'STOPPED')
  assert.equal(canDispatchScheduledUpdate(db, sos1.data.session.id), false)

  const pendingJobs = db
    .prepare(`SELECT COUNT(*) AS count FROM scheduled_jobs WHERE session_id = ? AND status = 'PENDING'`)
    .get(sos1.data.session.id)
  assert.equal(pendingJobs.count, 0)

  // Idempotent second stop
  const cgStop2 = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}/stop`, {
    method: 'POST',
    token: cgToken,
  })
  assert.equal(cgStop2.status, 200)
  assert.equal(cgStop2.data.alreadyStopped, true)

  // Location submission after stop rejected with 409
  const locAfterStop = await api(baseUrl, `/api/v1/sos/${sos1.data.session.id}/locations`, {
    method: 'POST',
    token: userToken,
    body: { latitude: 12.9716, longitude: 77.5946 },
  })
  assert.equal(locAfterStop.status, 409)

  // 10. Audit events recorded
  const audit = await api(baseUrl, '/api/v1/audit', { token: userToken })
  assert.equal(audit.status, 200)
  assert.ok(audit.data.events.length >= 4)
})
