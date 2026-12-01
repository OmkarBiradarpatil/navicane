import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:5173'

let browser
const launchOpts = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'] }
try {
  browser = await chromium.launch({ channel: 'chrome', ...launchOpts })
} catch {
  browser = await chromium.launch({ channel: 'msedge', ...launchOpts })
}

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  permissions: ['geolocation'],
  geolocation: { latitude: 15.8497, longitude: 74.4977, accuracy: 22 },
})
const page = await context.newPage()

// 1. Login with Shared Team Demo
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /Shared Team Demo/i }).click()
await page.waitForURL('**/#/home', { timeout: 10000 })

// 2. Virtual Device Lab -> USE MY CURRENT LOCATION
await page.getByRole('button', { name: 'Virtual Lab' }).click()
await page.waitForURL('**/#/virtual-device-lab', { timeout: 5000 })
await page.getByRole('button', { name: /USE MY CURRENT LOCATION/i }).click()
await page.waitForSelector('text=Status: CAPTURED', { timeout: 10000 })

const latVal = await page.getByLabel('Simulated Latitude').inputValue()
const lonVal = await page.getByLabel('Simulated Longitude').inputValue()
assert.equal(Number(latVal).toFixed(4), '15.8497')
assert.equal(Number(lonVal).toFixed(4), '74.4977')

// Trigger simulated SOS with injected real location
await page.getByRole('button', { name: /Trigger SOS/i }).click()
await page.waitForSelector('text=BACKEND PERSISTED', { timeout: 8000 })

// 3. Verify 5-stage SOS Activation Experience (#/alert)
await page.goto(`${BASE}/#/alert`, { waitUntil: 'networkidle' })
await page.waitForSelector('text=NAVICANE SOS ACTIVE', { timeout: 15000 })
assert(await page.getByRole('button', { name: /Open Active SOS Console/i }).isVisible(), 'Must show Open Active SOS Console button')
assert(await page.getByRole('button', { name: /Stop Location Sharing/i }).isVisible(), 'Must show Stop Location Sharing button')

// Stop sharing to keep DB clean
await page.getByRole('button', { name: /Stop Location Sharing/i }).click()
await page.waitForTimeout(500)

await browser.close()
console.log('ALL REAL LOCATION INJECTION & 5-STAGE SOS UI E2E TESTS PASSED')
