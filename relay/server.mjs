// Navicane reference relay.
//   1) Wi-Fi trigger: device POST /trigger  ->  broadcast to subscribed apps (WebSocket).
//   2) Email alerts:  app  POST /alert      ->  send emails to contacts via Resend.
//
//   node relay/server.mjs
//   env: TOKEN (shared secret), RESEND_API_KEY (for email), MAIL_FROM (optional)
//
// Uses only Node built-ins + global fetch (Node 18+). No dependencies.
import { createServer } from 'node:http'
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from '../backend/db.js'
import { createApiV1Handler } from '../backend/apiV1.js'

const PORT = process.env.PORT || 8787
const TOKEN = process.env.TOKEN || 'changeme'
const AUTH_SECRET = process.env.AUTH_SECRET || TOKEN + '-navicane-auth'
const RESEND_API_KEY = process.env.RESEND_API_KEY || ''
const MAIL_FROM = process.env.MAIL_FROM || 'Navicane <onboarding@resend.dev>'
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11' // WebSocket magic string

const __dirname = dirname(fileURLToPath(import.meta.url))
const USERS_FILE = join(__dirname, '.auth-users.json')
const resetCodes = new Map() // email -> { code, expiresAt }
const db = openDatabase(process.env.NAVICANE_DB_PATH || undefined)
const handleApiV1 = createApiV1Handler({ db, authSecret: AUTH_SECRET, readBody })

function loadUsers() {
  try {
    if (!existsSync(USERS_FILE)) return []
    const parsed = JSON.parse(readFileSync(USERS_FILE, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveUsers(users) {
  try { writeFileSync(USERS_FILE, JSON.stringify(users, null, 2)) } catch {}
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const derived = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

function signSession(user) {
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    email: user.email,
    role: user.role,
    name: user.name || '',
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  })).toString('base64url')
  const sig = createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

function verifySession(token) {
  const [payload, sig] = String(token || '').split('.')
  if (!payload || !sig) return null
  const expected = createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url')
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

const clients = new Set()
const tokenOf = (url) => new URL(url, 'http://x').searchParams.get('token')

function encodeFrame(str) {
  const payload = Buffer.from(str)
  const len = payload.length
  let header
  if (len < 126) header = Buffer.from([0x81, len])
  else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2) }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2) }
  return Buffer.concat([header, payload])
}
function broadcast(obj) {
  const frame = encodeFrame(JSON.stringify(obj))
  for (const sock of clients) { try { sock.write(frame) } catch {} }
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')) } catch { resolve({}) } })
  })
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  res.end(JSON.stringify(obj))
}

async function sendEmail(to, subject, text) {
  if (!RESEND_API_KEY) return { ok: false, error: 'email-not-configured' }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
    })
    if (r.ok) return { ok: true }
    const detail = await r.text().catch(() => '')
    return { ok: false, error: `resend-${r.status}`, detail }
  } catch (e) {
    return { ok: false, error: 'network', detail: String(e) }
  }
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { // CORS preflight for the browser app
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    })
    return res.end()
  }

  if (req.url.startsWith('/api/v1/')) {
    return handleApiV1(req, res)
  }

  if (req.url.startsWith('/health')) return send(res, 200, { ok: true, email: !!RESEND_API_KEY })

  // --- Navicane Authentication Endpoints ---
  if (req.method === 'POST' && req.url === '/auth/register') {
    const data = await readBody(req)
    const email = String(data.email || '').trim().toLowerCase()
    const password = String(data.password || '')
    const role = data.role === 'caregiver' ? 'caregiver' : 'user'
    const name = String(data.name || '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { ok: false, error: 'Please enter a valid email address.' })
    if (password.length < 8) return send(res, 400, { ok: false, error: 'Password must be at least 8 characters.' })
    const users = loadUsers()
    if (users.some((u) => u.email === email)) return send(res, 409, { ok: false, error: 'An account with this email already exists.' })
    const user = { id: randomUUID(), email, role, name, passwordHash: hashPassword(password), createdAt: Date.now() }
    users.push(user)
    saveUsers(users)
    const sessionToken = signSession(user)
    return send(res, 201, { ok: true, token: sessionToken, user: { id: user.id, email: user.email, role: user.role, name: user.name } })
  }

  if (req.method === 'POST' && req.url === '/auth/login') {
    const data = await readBody(req)
    const email = String(data.email || '').trim().toLowerCase()
    const password = String(data.password || '')
    const requestedRole = data.role === 'caregiver' ? 'caregiver' : data.role === 'user' ? 'user' : null
    if (!email || !password) return send(res, 400, { ok: false, error: 'Email and password are required.' })
    const users = loadUsers()
    const user = users.find((u) => u.email === email)
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return send(res, 401, { ok: false, error: 'Invalid email or password.' })
    }
    if (requestedRole && user.role !== requestedRole) {
      return send(res, 403, { ok: false, error: `This account is registered as a ${user.role}. Switch account type to sign in.` })
    }
    const sessionToken = signSession(user)
    return send(res, 200, { ok: true, token: sessionToken, user: { id: user.id, email: user.email, role: user.role, name: user.name } })
  }

  if (req.method === 'POST' && req.url === '/auth/forgot-password') {
    const data = await readBody(req)
    const email = String(data.email || '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { ok: false, error: 'Please enter a valid email address.' })
    const users = loadUsers()
    const user = users.find((u) => u.email === email)
    if (user) {
      const code = randomBytes(3).toString('hex').toUpperCase()
      resetCodes.set(email, { code, expiresAt: Date.now() + 15 * 60 * 1000 })
      if (RESEND_API_KEY) {
        await sendEmail(email, 'Navicane — Password recovery code', `Your Navicane password recovery code is: ${code}\n\nThis code expires in 15 minutes.`)
      }
    }
    return send(res, 200, { ok: true, message: 'If an account exists for this email, recovery instructions have been sent.' })
  }

  if (req.method === 'POST' && req.url === '/auth/reset-password') {
    const data = await readBody(req)
    const email = String(data.email || '').trim().toLowerCase()
    const code = String(data.code || '').trim().toUpperCase()
    const newPassword = String(data.newPassword || '')
    if (!email || !code || newPassword.length < 8) {
      return send(res, 400, { ok: false, error: 'Valid email, recovery code, and new password (min 8 chars) are required.' })
    }
    const entry = resetCodes.get(email)
    if (!entry || entry.code !== code || entry.expiresAt < Date.now()) {
      return send(res, 400, { ok: false, error: 'Invalid or expired recovery code.' })
    }
    const users = loadUsers()
    const idx = users.findIndex((u) => u.email === email)
    if (idx === -1) return send(res, 404, { ok: false, error: 'Account not found.' })
    users[idx].passwordHash = hashPassword(newPassword)
    saveUsers(users)
    resetCodes.delete(email)
    return send(res, 200, { ok: true, message: 'Password updated. You can now sign in.' })
  }

  if (req.method === 'GET' && req.url === '/auth/me') {
    const auth = req.headers.authorization || ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    const session = verifySession(token)
    if (!session) return send(res, 401, { ok: false, error: 'Session expired or invalid.' })
    return send(res, 200, { ok: true, user: { id: session.sub, email: session.email, role: session.role, name: session.name } })
  }

  if (req.method === 'POST' && req.url === '/auth/logout') {
    return send(res, 200, { ok: true })
  }

  // Friendly message if someone opens a relay URL in a browser (GET request).
  // A browser address bar sends GET; /trigger only acts on POST, so explain that
  // instead of returning a bare "not found".
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/trigger') || req.url.startsWith('/alert'))) {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' })
    return res.end(
      'Navicane relay is running.\n\n' +
      'This endpoint only acts on HTTP POST. Opening the link in a browser sends a GET, which does nothing.\n\n' +
      'To fire a test trigger from a terminal:\n' +
      '  curl.exe -X POST "https://<this-host>/trigger?token=YOUR_TOKEN"\n'
    )
  }

  // Device fires a trigger -> notify subscribed apps.
  if (req.method === 'POST' && req.url.startsWith('/trigger')) {
    if (tokenOf(req.url) !== TOKEN) return send(res, 401, { ok: false, error: 'unauthorized' })
    const data = await readBody(req)
    broadcast({ type: 'sos', deviceId: data.deviceId || 'device', at: Date.now(), id: randomUUID() })
    return send(res, 200, { ok: true, delivered: clients.size })
  }

  // App asks the relay to email the contacts.
  if (req.method === 'POST' && req.url.startsWith('/alert')) {
    if (tokenOf(req.url) !== TOKEN) return send(res, 401, { ok: false, error: 'unauthorized' })
    const data = await readBody(req)
    const contacts = Array.isArray(data.contacts) ? data.contacts : []
    const loc = data.location || {}
    const isTest = !!data.test
    const when = new Date().toLocaleString()
    const results = []
    for (const c of contacts) {
      if (!c.email) { results.push({ name: c.name, email: null, ok: false, error: 'no-email' }); continue }
      const subject = isTest ? 'Navicane — test alert (no action needed)' : `SOS alert — someone needs help`
      const lines = [
        isTest ? 'This is a TEST from Navicane. No action is needed.' : 'A Navicane emergency alert was triggered.',
        '',
        `Hi ${c.name || 'there'},`,
        isTest
          ? 'This is only a test to confirm alerts reach you.'
          : 'You are listed as an emergency contact. The person may need help.',
        '',
        loc.label ? `Location: ${loc.label}` : 'Location: not shared',
        loc.mapsUrl ? `Map: ${loc.mapsUrl}` : '',
        '',
        `Time: ${when}`,
        'Sent by Navicane.',
      ].filter(Boolean)
      const r = await sendEmail(c.email, subject, lines.join('\n'))
      results.push({ name: c.name, email: c.email, ok: r.ok, error: r.error })
    }
    return send(res, 200, {
      ok: true,
      configured: !!RESEND_API_KEY,
      delivered: results.filter((r) => r.ok).length,
      total: contacts.length,
      results,
    })
  }

  res.writeHead(404); res.end('not found')
})

server.on('upgrade', (req, socket) => {
  if (!req.url.startsWith('/subscribe') || tokenOf(req.url) !== TOKEN) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy()
  }
  const key = req.headers['sec-websocket-key']
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`)
  clients.add(socket)
  socket.on('close', () => clients.delete(socket))
  socket.on('error', () => clients.delete(socket))
})

server.listen(PORT, () => {
  console.log(`Navicane relay on http://localhost:${PORT}  (token: ${TOKEN})  email: ${RESEND_API_KEY ? 'on' : 'off'}`)
})
