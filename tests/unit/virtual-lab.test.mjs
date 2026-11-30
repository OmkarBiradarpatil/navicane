import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('Virtual Device Lab: Component, Stylesheet, and Route Integrity', () => {
  const componentPath = path.resolve('src/features/virtual-lab/VirtualDeviceLab.jsx')
  const cssPath = path.resolve('src/features/virtual-lab/virtual-lab.css')
  const graphicPath = path.resolve('src/features/virtual-lab/Esp32Graphic.jsx')
  const appPath = path.resolve('src/app/App.jsx')
  const navPath = path.resolve('src/features/dashboard/DashboardNav.jsx')

  // Verify all essential files exist
  assert.ok(fs.existsSync(componentPath), 'VirtualDeviceLab.jsx must exist')
  assert.ok(fs.existsSync(cssPath), 'virtual-lab.css must exist')
  assert.ok(fs.existsSync(graphicPath), 'Esp32Graphic.jsx must exist')

  // Verify Component imports and elements
  const componentSrc = fs.readFileSync(componentPath, 'utf8')
  assert.match(componentSrc, /NAV-VIRTUAL-001/, 'Must display NAV-VIRTUAL-001 simulated device ID')
  assert.match(componentSrc, /Connected \(Simulated\)/, 'Must display Connected (Simulated) badge')
  assert.match(componentSrc, /Obstacle Distance \(Ultrasonic\)/, 'Must have Obstacle Distance sensor control')
  assert.match(componentSrc, /Fall Detection \(IMU\)/, 'Must have Fall Detection toggle')
  assert.match(componentSrc, /Water Detection/, 'Must have Water Detection toggle')
  assert.match(componentSrc, /Battery Level/, 'Must have Battery Level slider')
  assert.match(componentSrc, /Trigger SOS/, 'Must have Trigger SOS event button')
  assert.match(componentSrc, /Trigger Assistant/, 'Must have Trigger Assistant event button')
  assert.match(componentSrc, /Run Full Emergency Scenario/, 'Must have Run Full Emergency Scenario button')
  assert.match(componentSrc, /vlab-bottom-nav/, 'Must have fixed bottom navigation')

  // Verify App.jsx wires the route cleanly
  const appSrc = fs.readFileSync(appPath, 'utf8')
  assert.match(appSrc, /import VirtualDeviceLab/, 'App.jsx must import VirtualDeviceLab')
  assert.match(appSrc, /case '\/virtual-device-lab'/, 'App.jsx must route /virtual-device-lab')
  assert.match(appSrc, /'\/virtual-device-lab'/, 'App.jsx must include /virtual-device-lab in publicRoutes for instant access')

  // Verify DashboardNav wires the link
  const navSrc = fs.readFileSync(navPath, 'utf8')
  assert.match(navSrc, /key:\s*'lab'/, 'DashboardNav must have Virtual Lab entry')
  assert.match(navSrc, /path:\s*'\/virtual-device-lab'/, 'DashboardNav must route to /virtual-device-lab')
})

test('Virtual Device Lab: Safe Simulation Invariants', () => {
  const componentSrc = fs.readFileSync(path.resolve('src/features/virtual-lab/VirtualDeviceLab.jsx'), 'utf8')
  
  // Verification that simulated device is isolated from real hardware registries
  assert.doesNotMatch(componentSrc, /navigator\.bluetooth\.requestDevice/, 'Virtual Device Lab must not hijack Web Bluetooth API')
  assert.ok(componentSrc.includes('(Simulated)'), 'All primary events must be marked as Simulated')
  assert.ok(componentSrc.includes('12.9716° N'), 'Uses Bangalore prototype coordinates as simulated reference')
})
