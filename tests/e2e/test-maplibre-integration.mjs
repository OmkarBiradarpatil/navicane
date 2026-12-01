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

const page = await browser.newPage({ viewport: { width: 390, height: 844 } })

// 1. Authenticate via Shared Team Demo Login
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /Shared Team Demo/i }).click()
await page.waitForURL('**/#/home', { timeout: 10000 })

// 2. Virtual Device Lab MapLibre Integration
await page.getByRole('button', { name: 'Virtual Lab' }).click()
await page.waitForURL('**/#/virtual-device-lab', { timeout: 5000 })
await page.waitForSelector('text=SIMULATED LOCATION', { timeout: 8000 })
await page.waitForSelector('text=© OpenStreetMap contributors · OpenFreeMap', { timeout: 8000 })
assert(await page.locator('[aria-label="NAVICANE Interactive Emergency Map"]').isVisible(), 'MapLibre canvas container must be visible in Virtual Device Lab')

// Trigger simulated SOS with custom coordinates (16.1691, 74.8230)
await page.getByLabel('Simulated Latitude').fill('16.1691')
await page.getByLabel('Simulated Longitude').fill('74.8230')
await page.getByRole('button', { name: /Trigger SOS/i }).click()
await page.waitForSelector('text=BACKEND PERSISTED', { timeout: 8000 })

// 3. Active SOS Console MapLibre Integration
await page.goto(`${BASE}/#/sos/live`, { waitUntil: 'networkidle' })
await page.waitForSelector('text=Emergency Location Map', { timeout: 8000 })
await page.waitForSelector('text=© OpenStreetMap contributors · OpenFreeMap', { timeout: 8000 })
assert(await page.locator('[aria-label="NAVICANE Interactive Emergency Map"]').isVisible(), 'MapLibre container must be visible in Active SOS Console')

// 4. Location History MapLibre Trail Integration
await page.goto(`${BASE}/#/locations`, { waitUntil: 'networkidle' })
await page.waitForSelector('text=© OpenStreetMap contributors · OpenFreeMap', { timeout: 8000 })
assert(await page.locator('[aria-label="NAVICANE Interactive Emergency Map"]').isVisible(), 'MapLibre trail container must be visible in Location History')

// 5. Desktop viewport check (1280x800) - zero horizontal overflow
await page.setViewportSize({ width: 1280, height: 800 })
await page.waitForTimeout(300)
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
assert.equal(overflow, false, 'Must have zero horizontal overflow on desktop viewport')

await browser.close()
console.log('ALL MAPLIBRE GL JS + OPENFREEMAP E2E INTEGRATION TESTS PASSED')
