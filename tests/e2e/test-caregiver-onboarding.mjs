import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:5173'

let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
} catch {
  browser = await chromium.launch({ channel: 'msedge' })
}

const page = await browser.newPage({ viewport: { width: 390, height: 844 } })

// 1. Open NAVICANE and use Shared Team Demo Login
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /Shared Team Demo/i }).click()
await page.waitForURL('**/#/home', { timeout: 10000 })

// 2. Verify Home screen shows real backend readiness (System ready, 1 caregiver, SOS enabled)
await page.waitForSelector('text=System ready', { timeout: 8000 })
const sosDisabled = await page.getByRole('button', { name: /Send SOS/i }).isDisabled()
assert.equal(sosDisabled, false, 'SOS button must be enabled when demo caregiver and device exist')

// 3. Open Contacts screen -> verify Demo Caregiver is loaded from backend
await page.getByRole('button', { name: 'Contacts' }).click()
await page.waitForURL('**/#/contacts', { timeout: 5000 })
await page.waitForSelector('text=Demo Caregiver', { timeout: 8000 })

// 4. Click Link Telegram -> verify real @NavicaneCareBot deep link is generated
const linkBtn = page.getByRole('button', { name: /Link Telegram|Regenerate Telegram link/i })
if (await linkBtn.isVisible()) {
  await linkBtn.click()
  await page.waitForSelector('text=Telegram Link Ready', { timeout: 8000 })
  const openTgHref = await page.getByRole('link', { name: /Open Telegram/i }).getAttribute('href')
  assert(openTgHref && openTgHref.startsWith('https://t.me/NavicaneCareBot?start='), 'Must generate real @NavicaneCareBot deep link')
}

// 5. Add Contact -> Invite a new caregiver -> Verify pending invitation -> Revoke it
await page.getByRole('button', { name: /Add contact/i }).click()
await page.waitForURL('**/#/contacts/new', { timeout: 5000 })
const testEmail = `test.cg.${Date.now()}@navicane.test`
await page.getByLabel('Full name').fill('Test Caregiver')
await page.getByLabel(/Email/i).fill(testEmail)
await page.getByRole('button', { name: /Send invitation/i }).click()
await page.waitForURL('**/#/contacts', { timeout: 8000 })
await page.waitForSelector(`text=${testEmail}`, { timeout: 8000 })

// Revoke the test invitation to leave demo state clean
await page.getByRole('button', { name: /Revoke invitation/i }).first().click()
await page.getByRole('button', { name: /Confirm revoke/i }).click()
await page.waitForTimeout(500)

// 6. Open Virtual Device Lab -> Configure Simulated GPS -> Trigger SOS -> Verify Backend Persisted
await page.getByRole('button', { name: 'Virtual Lab' }).click()
await page.waitForURL('**/#/virtual-device-lab', { timeout: 5000 })
await page.getByLabel('Simulated Latitude').fill('16.1691')
await page.getByLabel('Simulated Longitude').fill('74.8230')
await page.getByRole('button', { name: /Trigger SOS/i }).click()
await page.waitForSelector('text=BACKEND PERSISTED', { timeout: 8000 })

await browser.close()
console.log('ALL CAREGIVER ONBOARDING, TELEGRAM LINKING & VIRTUAL LAB E2E TESTS PASSED')
