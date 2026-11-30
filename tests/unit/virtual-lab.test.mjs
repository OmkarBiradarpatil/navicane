import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('Virtual Device Lab: Shell Integration & No Duplicate Shells', () => {
  const componentPath = path.resolve('src/features/virtual-lab/VirtualDeviceLab.jsx')
  const cssPath = path.resolve('src/features/virtual-lab/virtual-lab.css')
  const graphicPath = path.resolve('src/features/virtual-lab/Esp32Graphic.jsx')
  const appPath = path.resolve('src/app/App.jsx')
  const navPath = path.resolve('src/features/dashboard/DashboardNav.jsx')

  // Verify all essential files exist
  assert.ok(fs.existsSync(componentPath), 'VirtualDeviceLab.jsx must exist')
  assert.ok(fs.existsSync(cssPath), 'virtual-lab.css must exist')
  assert.ok(fs.existsSync(graphicPath), 'Esp32Graphic.jsx must exist')

  const componentSrc = fs.readFileSync(componentPath, 'utf8')
  const cssSrc = fs.readFileSync(cssPath, 'utf8')

  // Enforce reuse of existing AppHeader and TabBar
  assert.match(componentSrc, /import\s*\{[^}]*AppHeader[^}]*TabBar[^}]*\}\s*from/, 'Must import AppHeader and TabBar from ui.jsx')
  assert.match(componentSrc, /<AppHeader/, 'Must render existing AppHeader')
  assert.match(componentSrc, /<TabBar/, 'Must render existing TabBar')
  assert.match(componentSrc, /className="screen"/, 'Must render inside existing .screen layout')

  // Strictly enforce NO duplicate custom headers, phone shells, or bottom navs
  assert.doesNotMatch(componentSrc, /vlab-topbar/, 'Must not define or render duplicate topbar')
  assert.doesNotMatch(componentSrc, /vlab-bottom-nav/, 'Must not define or render duplicate bottom nav')
  assert.doesNotMatch(componentSrc, /vlab-shell/, 'Must not create standalone application shell')
  assert.doesNotMatch(cssSrc, /\.vlab-topbar/, 'CSS must not define duplicate topbar')
  assert.doesNotMatch(cssSrc, /\.vlab-bottom-nav/, 'CSS must not define duplicate bottom nav')
  assert.doesNotMatch(cssSrc, /\.vlab-shell/, 'CSS must not define separate application shell')

  // Verify DashboardNav has not added unauthorized buttons
  const navSrc = fs.readFileSync(navPath, 'utf8')
  assert.doesNotMatch(navSrc, /key:\s*'lab'/, 'DashboardNav must not contain unauthorized extra buttons')

  // Verify TabBar in ui.jsx includes Virtual Lab
  const uiSrc = fs.readFileSync(path.resolve('src/components/ui/ui.jsx'), 'utf8')
  assert.match(uiSrc, /key:\s*'lab'/, 'TabBar must have Virtual Lab tab')
  assert.match(uiSrc, /path:\s*'\/virtual-device-lab'/, 'TabBar Virtual Lab tab must route to /virtual-device-lab')

  // Verify App.jsx wires the route cleanly
  const appSrc = fs.readFileSync(appPath, 'utf8')
  assert.match(appSrc, /import VirtualDeviceLab/, 'App.jsx must import VirtualDeviceLab')
  assert.match(appSrc, /case '\/virtual-device-lab'/, 'App.jsx must route /virtual-device-lab')
  assert.match(appSrc, /'\/virtual-device-lab'/, 'App.jsx must include /virtual-device-lab in publicRoutes')
})

test('Virtual Device Lab: Feature Content & Safe Simulation Invariants', () => {
  const componentSrc = fs.readFileSync(path.resolve('src/features/virtual-lab/VirtualDeviceLab.jsx'), 'utf8')
  
  // Verify all 9 required feature content sections
  assert.match(componentSrc, /NAV-VIRTUAL-001/, 'Must display NAV-VIRTUAL-001 simulated device ID')
  assert.match(componentSrc, /Connected \(Simulated\)/, 'Must display Connected (Simulated) badge')
  assert.match(componentSrc, /Obstacle Distance \(Ultrasonic\)/, 'Must have Obstacle Distance sensor control')
  assert.match(componentSrc, /Fall Detection \(IMU\)/, 'Must have Fall Detection toggle')
  assert.match(componentSrc, /Water Detection/, 'Must have Water Detection toggle')
  assert.match(componentSrc, /Battery Level/, 'Must have Battery Level slider')
  assert.match(componentSrc, /Trigger SOS/, 'Must have Trigger SOS event button')
  assert.match(componentSrc, /Trigger Assistant/, 'Must have Trigger Assistant event button')
  assert.match(componentSrc, /Run Full Emergency Scenario/, 'Must have Run Full Emergency Scenario button')
  assert.match(componentSrc, /Live Event Timeline/, 'Must have Live Event Timeline')
  assert.match(componentSrc, /Telegram Bot/, 'Must have Telegram status indicator')

  // Verification that simulated device is isolated from real hardware registries
  assert.doesNotMatch(componentSrc, /navigator\.bluetooth\.requestDevice/, 'Virtual Device Lab must not hijack Web Bluetooth API')
  assert.ok(componentSrc.includes('(Simulated)'), 'All primary events must be marked as Simulated')
  assert.ok(componentSrc.includes('12.9716° N'), 'Uses Bangalore prototype coordinates as simulated reference')
})
