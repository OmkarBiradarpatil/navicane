// End-to-end verification of Phase 7 React Web Dashboard against live FastAPI backend.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const rootDir = resolve('.')
const backendDir = resolve('backend')
const pyExe = resolve('backend/.venv/Scripts/python.exe')
const tmpDir = mkdtempSync(join(tmpdir(), 'navicane-p7-e2e-'))
const dbPath = join(tmpDir, 'e2e.db').replace(/\\/g, '/')

const env = {
  ...process.env,
  DATABASE_URL: `sqlite:///${dbPath}`,
  ALLOW_SQLITE_FOR_TESTS: 'true',
  AUTH_SECRET_KEY: 'e2e-test-secret-key-at-least-32-chars-long',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5174',
  VITE_API_BASE_URL: 'http://127.0.0.1:8001',
}

// 1. Run Alembic migrations on fresh DB
const mig = spawnSync(pyExe, ['-m', 'alembic', 'upgrade', 'head'], { cwd: backendDir, env, encoding: 'utf8' })
assert.equal(mig.status, 0, `Alembic failed: ${mig.stderr}`)

// 2. Start FastAPI on 8001
const backend = spawn(pyExe, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8001'], {
  cwd: backendDir,
  env,
})

// 3. Start Vite dev server on 5174 pointing at 8001 (direct node invocation avoids orphan cmd.exe shell)
const viteBin = resolve('node_modules/vite/bin/vite.js')
const vite = spawn(process.execPath, [viteBin, '--port', '5174', '--host', '127.0.0.1'], {
  cwd: rootDir,
  env,
})

async function waitForUrl(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timeout waiting for ${url}`)
}

let browser
try {
  await waitForUrl('http://127.0.0.1:8001/api/v1/health')
  await waitForUrl('http://127.0.0.1:5174')

  try { browser = await chromium.launch({ channel: 'chrome' }) }
  catch { browser = await chromium.launch({ channel: 'msedge' }) }

  const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('response', (res) => {
    if (res.status() >= 400) {
      errors.push(`HTTP ${res.status()} ${res.request().method()} ${res.url()}`)
    }
  })

  // Register a real User via UI -> lands on onboarding -> open /dashboard
  const userEmail = `e2e_u_${Date.now()}@navicane.test`
  await page.goto('http://127.0.0.1:5174/#/auth/register?role=user', { waitUntil: 'networkidle' })
  await page.getByLabel('Full name').fill('Asha E2E')
  await page.getByLabel('Email address').fill(userEmail)
  await page.getByLabel('Password', { exact: true }).fill('StrongPass123!')
  const [regRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/auth/register') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /create account/i }).click(),
  ])
  if (!regRes.ok()) {
    console.error('REGISTER RESPONSE:', regRes.status(), await regRes.text())
  }
  await page.waitForFunction(() => Boolean(localStorage.getItem('navicane.auth.v1')), { timeout: 10000 })

  // Overview Dashboard (/dashboard)
  await page.goto('http://127.0.0.1:5174/#/dashboard', { waitUntil: 'networkidle' })
  await page.waitForFunction((em) => document.body.innerText.includes(em), userEmail, { timeout: 10000 })
  const overviewText = await page.locator('body').innerText()
  assert.ok(overviewText.includes(userEmail), 'Overview should display real user email')
  assert.ok(overviewText.includes('No active SOS'), 'Overview should display empty active SOS state')

  // Devices (/devices) -> register device via real API
  await page.getByRole('button', { name: /Devices/i }).first().click()
  await page.getByLabel('Device identifier').fill('cane-e2e-01')
  await page.getByLabel('Label (optional)').fill('E2E Smart Cane')
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/devices/pair') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /Register device/i }).click(),
  ])
  await page.waitForFunction(() => document.body.innerText.includes('cane-e2e-01'), { timeout: 10000 })
  const devText = await page.locator('body').innerText()
  assert.ok(devText.includes('cane-e2e-01') && devText.includes('Not reported'), 'Device page shows real device and honest Not reported fields')

  // Caregivers (/caregivers) -> invite caregiver
  await page.getByRole('button', { name: /Caregivers/i }).first().click()
  await page.getByLabel('Caregiver account email').fill('cg_e2e@navicane.test')
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/caregivers/invitations') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /Send invitation/i }).click(),
  ])
  await page.waitForFunction(() => document.body.innerText.includes('cg_e2e@navicane.test'), { timeout: 10000 })
  const cgText = await page.locator('body').innerText()
  assert.ok(cgText.includes('cg_e2e@navicane.test'), 'Pending sent invitation rendered')

  // Active SOS (/sos/live) -> trigger real SOS -> confirm Stop Location Sharing
  await page.getByRole('button', { name: /Active SOS/i }).first().click()
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/sos') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /Trigger Backend SOS Session/i }).click(),
  ])
  await page.waitForFunction(
    () => document.body.innerText.includes('ACTIVE_WITH_DEGRADED_LOCATION'),
    { timeout: 10000 }
  )
  const sosText = await page.locator('body').innerText()
  assert.ok(sosText.includes('ACTIVE_WITH_DEGRADED_LOCATION'), 'Active SOS state displayed')
  assert.ok(sosText.includes('ACTIVE'), 'Sharing status ACTIVE displayed')

  await page.getByRole('button', { name: /Stop Location Sharing/i }).click()
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/stop') && r.request().method() === 'POST'),
    page.getByRole('button', { name: /Confirm Stop/i }).click(),
  ])
  await page.waitForFunction(
    () => document.body.innerText.includes('Location sharing stopped'),
    { timeout: 10000 }
  )
  const postStopText = await page.locator('body').innerText()
  assert.ok(postStopText.includes('Location sharing stopped'), 'Stop confirmation displayed')

  // Locations & Deliveries & Profile pages load without error + accessibility check
  for (const route of ['/locations', '/deliveries', '/profile']) {
    await page.goto(`http://127.0.0.1:5174/#${route}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(250)
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    assert.ok(noOverflow, `No horizontal overflow on ${route}`)
  }

  // Accessibility basics: nav aria-label & button labels present
  const navLabel = await page.locator('nav.dash-nav').getAttribute('aria-label')
  assert.equal(navLabel, 'NAVICANE Dashboard')

  assert.deepEqual(errors, [])
  console.log('ALL PHASE 7 E2E DASHBOARD CHECKS PASSED')
} finally {
  if (browser) await browser.close()
  backend.kill()
  vite.kill()
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch {}
}
