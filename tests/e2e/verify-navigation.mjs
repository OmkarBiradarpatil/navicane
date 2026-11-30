import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const BASE = 'http://localhost:5173'

let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
} catch {
  browser = await chromium.launch({ channel: 'msedge' })
}
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })

// Seed demo mode and navigate to Home
await page.goto(`${BASE}/?demo=1#/home`, { waitUntil: 'networkidle' })
assert(page.url().includes('#/home'), 'Expected Home route')

// TEST 1: Home -> Trigger -> Back -> Home
await page.getByRole('button', { name: 'Trigger' }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/trigger'), 'Expected Trigger route')
await page.getByRole('button', { name: 'Back' }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/home'), 'Expected Back from Trigger to return to Home')

// TEST 2: Home -> Trigger -> Bluetooth button -> Set up / Manage setup -> Back -> Trigger
await page.getByRole('button', { name: 'Trigger' }).click()
await page.getByRole('button', { name: /Bluetooth button/i }).click()
await page.getByRole('button', { name: /Manage setup|Set up now/i }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/trigger/bluetooth'), 'Expected Bluetooth pairing route')
await page.getByRole('button', { name: 'Back' }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/trigger'), 'Expected Back from Bluetooth pairing to return to Trigger')

// TEST 4, 5, 6: Home -> Sensor Monitoring / Environment Awareness / Alert Center -> Back -> Home
for (const [label, route] of [
  [/Sensor Monitoring/i, '#/sensors'],
  [/Environmental Awareness/i, '#/environment'],
  [/Alert Status/i, '#/alerts'],
]) {
  await page.goto(`${BASE}/?demo=1#/home`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: label }).click()
  await page.waitForTimeout(150)
  assert(page.url().includes(route), `Expected ${route}`)
  await page.getByRole('button', { name: 'Back' }).click()
  await page.waitForTimeout(150)
  assert(page.url().includes('#/home'), `Expected Back from ${route} to return to Home`)
}

// TEST 7-10: Overview (#/dashboard) auth/backend recovery + Back to Home (when unauthenticated)
await page.evaluate(() => localStorage.removeItem('navicane.auth.v1'))
await page.goto(`${BASE}/#/dashboard`, { waitUntil: 'networkidle' })
await page.waitForSelector('text=/Authentication Required|Backend Sync Unavailable/', { timeout: 5000 })
assert(await page.getByRole('button', { name: /Sign In Again/i }).isVisible(), 'Sign In Again must be visible')
assert(await page.getByRole('button', { name: /Retry/i }).isVisible(), 'Retry must be visible')
assert(await page.getByRole('button', { name: /Back to Home/i }).isVisible(), 'Back to Home must be visible')
await page.getByRole('button', { name: /Back to Home/i }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/home'), 'Expected Back to Home from Overview auth recovery')

// TEST 12 & 13: Direct nested route refresh + Invalid route fallback
await page.goto(`${BASE}/?demo=1#/devices`, { waitUntil: 'networkidle' })
await page.reload({ waitUntil: 'networkidle' })
assert(await page.getByRole('button', { name: 'Back' }).isVisible(), 'Nested route must have Back button after refresh')
await page.getByRole('button', { name: 'Back' }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/dashboard'), 'Direct nested /devices Back must fall back to /dashboard')

await page.goto(`${BASE}/?demo=1#/nonexistent-xyz`, { waitUntil: 'networkidle' })
assert(await page.getByText('Page Not Found').isVisible(), 'Invalid route must show Page Not Found')
await page.getByRole('button', { name: /Back to Home/i }).click()
await page.waitForTimeout(150)
assert(page.url().includes('#/home'), 'Expected Back to Home from Not Found')

await browser.close()
console.log('ALL E2E NAVIGATION & AUTH RECOVERY TESTS PASSED')
