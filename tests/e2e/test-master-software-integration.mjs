import test from 'node:test'
import assert from 'node:assert/strict'

const API_BASE = 'http://127.0.0.1:8000/api/v1'

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, ok: res.ok, data }
}

test('Master Software Integration: Demo Login, Telegram Linking, Virtual Lab SOS, and Idempotency', async (t) => {
  // 1. Health check
  const health = await api('/health')
  assert.equal(health.status, 200)
  assert.equal(health.data.ok, true)
  assert.equal(health.data.database, 'ok')

  // 2. Shared Demo Login (User role)
  const loginUser1 = await api('/auth/demo-login', { method: 'POST', body: { role: 'user' } })
  assert.equal(loginUser1.status, 200)
  assert(loginUser1.data.token, 'Must return valid JWT token')
  assert(loginUser1.data.refresh_token, 'Must return valid refresh token')
  assert.equal(loginUser1.data.user.email, 'demo.user@navicane.test')
  assert.equal(loginUser1.data.user.role, 'user')
  const userToken = loginUser1.data.token
  const userId = loginUser1.data.user.id

  // 3. Shared Demo Login (Caregiver role)
  const loginCg = await api('/auth/demo-login', { method: 'POST', body: { role: 'caregiver' } })
  assert.equal(loginCg.status, 200)
  assert.equal(loginCg.data.user.email, 'demo.caregiver@navicane.test')
  assert.equal(loginCg.data.user.role, 'caregiver')
  const cgToken = loginCg.data.token
  const cgId = loginCg.data.user.id

  // 4. Idempotency Verification: Repeated demo logins must NEVER create duplicate accounts
  const loginUser2 = await api('/auth/demo-login', { method: 'POST', body: { role: 'user' } })
  assert.equal(loginUser2.status, 200)
  assert.equal(loginUser2.data.user.id, userId, 'User ID must be identical across repeated demo logins')

  // 5. Multi-session Access: Two independent browser sessions can authenticate and query user profile
  const me1 = await api('/me', { token: userToken })
  assert.equal(me1.status, 200)
  assert.equal(me1.data.id, userId)

  const me2 = await api('/me', { token: cgToken })
  assert.equal(me2.status, 200)
  assert.equal(me2.data.id, cgId)

  // 6. Caregiver Relationship Verification
  const cgList = await api('/caregivers', { token: userToken })
  assert.equal(cgList.status, 200)
  assert.equal(cgList.data.caregivers.length, 1, 'Exactly one shared demo caregiver relationship must exist')
  const relationship = cgList.data.caregivers[0]
  assert.equal(relationship.email, 'demo.caregiver@navicane.test')
  assert.equal(relationship.full_name, 'Demo Caregiver')
  const relationshipId = relationship.link_id

  // 7. Real Telegram Linking Token Generation
  const linkRes = await api('/telegram/link', {
    method: 'POST',
    token: userToken,
    body: { relationship_id: relationshipId },
  })
  assert.equal(linkRes.status, 201)
  assert(linkRes.data.deep_link.startsWith('https://t.me/NavicaneCareBot?start='), 'Must produce valid bot deep link')
  assert(linkRes.data.linking_code, 'Must produce raw linking code')
  assert(linkRes.data.expires_at, 'Must specify linking code expiry timestamp')

  // 8. Virtual Device Lab SOS Submission to Real Backend
  const idempotencyKey = `vlab-e2e-${Date.now()}`
  const sosRes = await api('/sos', {
    method: 'POST',
    token: userToken,
    body: {
      trigger_source: 'virtual_device_lab',
      idempotency_key: idempotencyKey,
      location: {
        latitude: 12.9716,
        longitude: 77.5946,
        accuracy_meters: 10,
        source: 'simulated_gps',
      },
    },
  })
  assert.equal(sosRes.status, 201)
  assert.equal(sosRes.data.created, true)
  assert.equal(sosRes.data.session.emergency_status, 'ACTIVE')
  assert.equal(sosRes.data.session.sharing_status, 'ACTIVE')
  assert.equal(sosRes.data.session.location_availability, 'AVAILABLE')
  const sessionId = sosRes.data.session.id

  // 9. Verify Deduplication: Re-submitting the exact same idempotency key must not create a duplicate
  const dupSos = await api('/sos', {
    method: 'POST',
    token: userToken,
    body: {
      trigger_source: 'virtual_device_lab',
      idempotency_key: idempotencyKey,
    },
  })
  assert.equal(dupSos.status, 201)
  assert.equal(dupSos.data.created, false, 'Duplicate event must be acknowledged idempotently (created=false)')
  assert.equal(dupSos.data.session.id, sessionId)

  // 10. Dashboard Summary Verification
  const summary = await api('/dashboard/summary', { token: userToken })
  assert.equal(summary.status, 200)
  assert.equal(summary.data.user.email, 'demo.user@navicane.test')
  assert.equal(summary.data.device_count, 1)
  assert.equal(summary.data.caregiver_count, 1)
  assert.equal(summary.data.active_sos_count >= 1, true)
  assert.equal(summary.data.latest_sos.id, sessionId)

  // 11. Caregiver Stop Sharing Verification (Preserving Emergency Status)
  const stopRes = await api(`/sos/${sessionId}/stop`, {
    method: 'POST',
    token: userToken,
  })
  assert.equal(stopRes.status, 200)
  assert.equal(stopRes.data.session.sharing_status, 'STOPPED')
  assert.equal(stopRes.data.session.emergency_status, 'ACTIVE', 'Emergency must remain active when location sharing is stopped')
  assert(stopRes.data.session.stopped_at, 'Must record stopped_at timestamp')
  assert.equal(stopRes.data.session.next_update_at, null, 'Must cancel future scheduled location updates')

  // 12. Security & Authorization: Unauthorized requests must be rejected
  const unauthRes = await api('/caregivers')
  assert.equal(unauthRes.status, 401)

  const idorRes = await api(`/sos/${sessionId}/stop`, {
    method: 'POST',
    headers: { 'Authorization': 'Bearer invalid-token-xyz' },
  })
  assert.equal(idorRes.status, 401)
})
