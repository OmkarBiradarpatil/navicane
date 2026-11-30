// Local verification script for the Navicane/OpenSOS relay.
// Tests /health, unauthorized 401 rejection, valid POST /trigger, and WebSocket delivery
// without sending any real emergency emails.
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const PORT = '8799'
const TOKEN = 'verify-local-token'

const srv = spawn('node', ['relay/server.mjs'], {
  env: { ...process.env, PORT, TOKEN, RESEND_API_KEY: '' },
})

try {
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Relay startup timeout')), 5000)
    srv.stdout.once('data', () => { clearTimeout(t); resolve() })
  })

  const health = await fetch(`http://localhost:${PORT}/health`).then((r) => r.json())
  assert.equal(health.ok, true)
  assert.equal(health.email, false)

  const unauthRes = await fetch(`http://localhost:${PORT}/trigger?token=invalid`, { method: 'POST' })
  assert.equal(unauthRes.status, 401)

  const ws = new WebSocket(`ws://localhost:${PORT}/subscribe?token=${TOKEN}`)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

  const msgPromise = new Promise((resolve) => {
    ws.onmessage = (e) => resolve(JSON.parse(e.data))
  })

  const trigRes = await fetch(`http://localhost:${PORT}/trigger?token=${TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'esp32-verify-1' }),
  })
  assert.equal(trigRes.status, 200)
  const trigBody = await trigRes.json()
  assert.equal(trigBody.ok, true)
  assert.equal(trigBody.delivered, 1)

  const wsMsg = await msgPromise
  assert.equal(wsMsg.type, 'sos')
  assert.equal(wsMsg.deviceId, 'esp32-verify-1')

  ws.close()
  console.log('ALL RELAY VERIFICATION CHECKS PASSED')
} finally {
  srv.kill()
}
