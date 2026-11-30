import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

async function runVisualAcceptance() {
  mkdirSync('preview', { recursive: true })
  console.log('Launching browser via msedge channel...')
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  const consoleErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => consoleErrors.push(err.message))

  const baseUrl = 'http://127.0.0.1:5173'

  console.log('1. Capturing Existing NAVICANE Application Home Screen...')
  await page.goto(`${baseUrl}/?demo=1#/home`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'preview/existing-home.png' })

  console.log('2. Capturing Integrated Virtual Device Lab Screen...')
  await page.goto(`${baseUrl}/#/virtual-device-lab`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)

  // Verify elements exist in DOM
  const hasAppHeader = await page.isVisible('.app-header')
  const hasTabBar = await page.isVisible('.tabbar')
  const hasDuplicateTopbar = await page.$('.vlab-topbar') !== null
  const hasDuplicateBottomNav = await page.$('.vlab-bottom-nav') !== null

  console.log(`- Uses existing AppHeader: ${hasAppHeader}`)
  console.log(`- Uses existing TabBar: ${hasTabBar}`)
  console.log(`- Duplicate topbar present: ${hasDuplicateTopbar}`)
  console.log(`- Duplicate bottomnav present: ${hasDuplicateBottomNav}`)

  await page.screenshot({ path: 'preview/virtual-lab-integrated.png' })

  console.log('3. Interacting with Sensor Simulation Controls...')
  // Click Fall detection
  const fallBtn = page.locator('.vlab-toggle-btn:has-text("Fall")')
  await fallBtn.click()
  await page.waitForTimeout(300)

  // Click Water detection
  const waterBtn = page.locator('.vlab-toggle-btn:has-text("Water")')
  await waterBtn.click()
  await page.waitForTimeout(300)

  // Click Trigger SOS (Simulated)
  const sosBtn = page.locator('.vlab-sos-btn')
  await sosBtn.click()
  await page.waitForTimeout(500)

  // Click Trigger Assistant (Simulated)
  const assistantBtn = page.locator('.vlab-assistant-btn')
  await assistantBtn.click()
  await page.waitForTimeout(500)

  await page.screenshot({ path: 'preview/virtual-lab-interacted.png' })

  console.log('4. Testing Dark Mode Rendering...')
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark')
  })
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'preview/virtual-lab-dark.png' })

  console.log('Verification Complete!')
  console.log('Console Errors caught:', consoleErrors.length)
  if (consoleErrors.length > 0) {
    console.error('Errors:', consoleErrors)
  }

  await browser.close()
}

runVisualAcceptance().catch((err) => {
  console.error('Visual verification failed:', err)
  process.exit(1)
})
