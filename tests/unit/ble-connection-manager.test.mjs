import test from 'node:test'
import assert from 'node:assert/strict'
import { BleConnectionManager, BLE_STATES } from '../../src/devices/ble/bleConnectionManager.js'
import {
  NAVICANE_SERVICE_UUID,
  CHAR_SENSOR_TELEMETRY_UUID,
  CHAR_DEVICE_CONTROL_UUID,
  CHAR_DEVICE_STATUS_UUID,
  CHAR_SOS_EVENT_UUID,
  CHAR_BUTTON_EVENT_UUID,
} from '../../src/devices/ble/telemetryProtocol.js'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

function toDataView(objOrStr) {
  const str = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr)
  const bytes = new TextEncoder().encode(str)
  return new DataView(bytes.buffer)
}

function createFakeChar(uuid, { notify = true, write = false } = {}) {
  const listeners = new Map()
  let notificationsStarted = 0
  let notificationsStopped = 0
  return {
    uuid,
    properties: { notify, read: true, write, writeWithoutResponse: write },
    async startNotifications() { notificationsStarted += 1 },
    async stopNotifications() { notificationsStopped += 1 },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    emitValue(payload) {
      const dv = toDataView(payload)
      for (const fn of listeners.get('characteristicvaluechanged') || []) {
        fn({ target: { value: dv } })
      }
    },
    listenerCount(type = 'characteristicvaluechanged') {
      return listeners.get(type)?.size || 0
    },
    getStats() {
      return { notificationsStarted, notificationsStopped }
    },
  }
}

function createFakeDevice({ missingChar = null, missingService = false, failGatt = false } = {}) {
  const chars = new Map([
    [CHAR_SENSOR_TELEMETRY_UUID, createFakeChar(CHAR_SENSOR_TELEMETRY_UUID, { notify: true })],
    [CHAR_DEVICE_CONTROL_UUID, createFakeChar(CHAR_DEVICE_CONTROL_UUID, { notify: false, write: true })],
    [CHAR_DEVICE_STATUS_UUID, createFakeChar(CHAR_DEVICE_STATUS_UUID, { notify: true })],
    [CHAR_SOS_EVENT_UUID, createFakeChar(CHAR_SOS_EVENT_UUID, { notify: true })],
    [CHAR_BUTTON_EVENT_UUID, createFakeChar(CHAR_BUTTON_EVENT_UUID, { notify: true })],
  ])
  const devListeners = new Map()
  const gatt = {
    connected: false,
    async connect() {
      if (failGatt) throw Object.assign(new Error('GATT failed'), { name: 'NetworkError' })
      gatt.connected = true
      return gatt
    },
    disconnect() {
      gatt.connected = false
    },
    async getPrimaryService(uuid) {
      if (missingService || uuid !== NAVICANE_SERVICE_UUID) {
        throw Object.assign(new Error('No service'), { name: 'NotFoundError' })
      }
      return {
        async getCharacteristic(cuuid) {
          if (missingChar === cuuid || !chars.has(cuuid)) {
            throw Object.assign(new Error('Missing characteristic'), { name: 'NotFoundError' })
          }
          return chars.get(cuuid)
        },
      }
    },
  }
  return {
    id: 'esp32-dev-01',
    name: 'Navicane-Cane',
    gatt,
    chars,
    addEventListener(type, fn) {
      if (!devListeners.has(type)) devListeners.set(type, new Set())
      devListeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      devListeners.get(type)?.delete(fn)
    },
    emitDisconnect() {
      gatt.connected = false
      for (const fn of devListeners.get('gattserverdisconnected') || []) fn()
    },
  }
}

test('diagnoseEnvironment detects insecure context, unsupported browser, and adapter off', async () => {
  const m1 = new BleConnectionManager({ isSecureContext: () => false, getBluetooth: () => ({ requestDevice: async () => {} }), getStorage: createMemoryStorage })
  const d1 = await m1.diagnoseEnvironment()
  assert.equal(d1.ok, false)
  assert.equal(d1.firstFailingStage, 'SECURE_CONTEXT')

  const m2 = new BleConnectionManager({ isSecureContext: () => true, getBluetooth: () => null, getStorage: createMemoryStorage })
  const d2 = await m2.diagnoseEnvironment()
  assert.equal(d2.ok, false)
  assert.equal(d2.firstFailingStage, 'UNSUPPORTED_BROWSER')

  const m3 = new BleConnectionManager({
    isSecureContext: () => true,
    getBluetooth: () => ({ requestDevice: async () => {}, getAvailability: async () => false }),
    getStorage: createMemoryStorage,
  })
  const d3 = await m3.diagnoseEnvironment()
  assert.equal(d3.ok, false)
  assert.equal(d3.firstFailingStage, 'BLUETOOTH_ADAPTER_OFF')
})

test('connect handles permission denial, selection cancel, GATT failure, missing service, and missing characteristic', async () => {
  const cases = [
    { err: Object.assign(new Error('User denied'), { name: 'NotAllowedError' }), expected: 'PERMISSION_DENIED' },
    { err: Object.assign(new Error('User cancelled the requestDevice() chooser.'), { name: 'NotFoundError' }), expected: 'SELECTION_CANCELLED' },
  ]
  for (const c of cases) {
    const mgr = new BleConnectionManager({
      isSecureContext: () => true,
      getBluetooth: () => ({ requestDevice: async () => { throw c.err } }),
      getStorage: createMemoryStorage,
    })
    await assert.rejects(() => mgr.connect(), (e) => e.code === c.expected)
    assert.equal(mgr.getSnapshot().connectionState, BLE_STATES.ERROR)
  }

  for (const opts of [
    { failGatt: true, expected: 'GATT_CONNECTION_FAILED' },
    { missingService: true, expected: 'SERVICE_NOT_FOUND' },
    { missingChar: CHAR_SOS_EVENT_UUID, expected: 'CHARACTERISTIC_NOT_FOUND' },
  ]) {
    const fakeDev = createFakeDevice(opts)
    const mgr = new BleConnectionManager({
      isSecureContext: () => true,
      getBluetooth: () => ({ requestDevice: async () => fakeDev }),
      getStorage: createMemoryStorage,
    })
    await assert.rejects(() => mgr.connect(), (e) => e.code === opts.expected)
    assert.equal(mgr.getSnapshot().isConnected, false)
  }
})

test('connect discovers FE61-FE65, filters malformed/duplicate frames, delivers FE64 SOS to backend, and cleans up on disconnect/reconnect', async () => {
  const fakeDev = createFakeDevice()
  const sosCalls = []
  const triggers = []
  const storage = createMemoryStorage()

  const mgr = new BleConnectionManager({
    isSecureContext: () => true,
    getBluetooth: () => ({ requestDevice: async () => fakeDev, getAvailability: async () => true }),
    acquireLocation: async () => ({ ok: false, error: 'GPS unavailable' }),
    submitSos: async (payload) => {
      sosCalls.push(payload)
      return { created: true, session: { id: 'sos-session-1' } }
    },
    onTrigger: (extra) => triggers.push(extra),
    getStorage: () => storage,
  })

  const snap = await mgr.connect({ backendDeviceId: 'dev-123' })
  assert.equal(snap.connectionState, BLE_STATES.CONNECTED)
  assert.equal(snap.serviceDiscovered, true)
  assert.equal(snap.notificationsSubscribed, true)
  assert.equal(snap.characteristics.SENSOR_TELEMETRY.subscribed, true)
  assert.equal(snap.characteristics.DEVICE_CONTROL.writable, true)
  assert.equal(snap.characteristics.SOS_EVENT.subscribed, true)

  // Malformed JSON and SENSOR_TELEMETRY must not crash or trigger SOS
  fakeDev.chars.get(CHAR_SENSOR_TELEMETRY_UUID).emitValue('{bad-json')
  fakeDev.chars.get(CHAR_SENSOR_TELEMETRY_UUID).emitValue({
    v: 1, type: 'SENSOR_TELEMETRY', seq: 1, ts: 1000,
    s: [{ id: 'F', cm: null, q: 'OOR', h: 'OK', t: 1000 }],
  })
  assert.equal(sosCalls.length, 0)

  // Valid FE64 SOS_EVENT triggers backend POST /api/v1/sos even without GPS; duplicate seq is ignored
  fakeDev.chars.get(CHAR_SOS_EVENT_UUID).emitValue({
    v: 1, type: 'SOS_EVENT', seq: 10, ts: 5000, eventId: 'esp32-sos-10',
  })
  fakeDev.chars.get(CHAR_SOS_EVENT_UUID).emitValue({
    v: 1, type: 'SOS_EVENT', seq: 10, ts: 5000, eventId: 'esp32-sos-10',
  })
  await new Promise((r) => setTimeout(r, 20))

  assert.equal(sosCalls.length, 1)
  assert.equal(sosCalls[0].trigger_source, 'ble_button')
  assert.equal(sosCalls[0].device_id, 'dev-123')
  assert.equal(sosCalls[0].location, null)
  assert.equal(sosCalls[0].idempotency_key, 'ble-esp32-dev-01-esp32-sos-10')
  assert.equal(mgr.getSnapshot().backendSosStatus, 'PERSISTED')
  assert.equal(triggers.length, 1)

  // Unexpected disconnect -> CONNECTION_LOST and listeners cleaned up
  fakeDev.emitDisconnect()
  assert.equal(mgr.getSnapshot().connectionState, BLE_STATES.CONNECTION_LOST)
  assert.equal(fakeDev.chars.get(CHAR_SOS_EVENT_UUID).listenerCount(), 0)

  // Reconnect restores subscriptions without duplicate listeners
  await mgr.reconnect({ backendDeviceId: 'dev-123' })
  assert.equal(mgr.getSnapshot().connectionState, BLE_STATES.CONNECTED)
  assert.equal(fakeDev.chars.get(CHAR_SOS_EVENT_UUID).listenerCount(), 1)

  // Explicit disconnect cleans up
  mgr.disconnect()
  assert.equal(mgr.getSnapshot().connectionState, BLE_STATES.DISCONNECTED)
  assert.equal(fakeDev.chars.get(CHAR_SOS_EVENT_UUID).listenerCount(), 0)
})

test('queues SOS offline when backend fails and flushes on retry', async () => {
  const fakeDev = createFakeDevice()
  const storage = createMemoryStorage()
  let shouldFail = true
  const delivered = []

  const mgr = new BleConnectionManager({
    isSecureContext: () => true,
    getBluetooth: () => ({ requestDevice: async () => fakeDev }),
    acquireLocation: async () => ({ ok: false }),
    submitSos: async (payload) => {
      if (shouldFail) throw new Error('Network down')
      delivered.push(payload)
      return { created: true, session: { id: 'sos-flushed-1' } }
    },
    onTrigger: () => {},
    getStorage: () => storage,
  })

  await mgr.connect()
  fakeDev.chars.get(CHAR_SOS_EVENT_UUID).emitValue({
    v: 1, type: 'SOS_EVENT', seq: 1, ts: 2000, eventId: 'evt-1',
  })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(mgr.getSnapshot().backendSosStatus, 'QUEUED_OFFLINE')
  assert.equal(mgr.getSnapshot().queuedSosCount, 1)

  shouldFail = false
  const res = await mgr.flushOfflineSosQueue()
  assert.equal(res.flushed, 1)
  assert.equal(res.remaining, 0)
  assert.equal(delivered.length, 1)
  assert.equal(mgr.getSnapshot().backendSosStatus, 'PERSISTED')
})

test('handles FALL_CONFIRMATION_REQUIRED, writes FALL_OK/FALL_SOS to FE62, and distinguishes AUTOMATIC_FALL_SOS', async () => {
  const fakeDev = createFakeDevice()
  const writes = []
  const ctrlChar = fakeDev.chars.get(CHAR_DEVICE_CONTROL_UUID)
  ctrlChar.writeValueWithResponse = async (bytes) => {
    writes.push(JSON.parse(new TextDecoder().decode(bytes)))
  }

  const sosCalls = []
  const mgr = new BleConnectionManager({
    isSecureContext: () => true,
    getBluetooth: () => ({ requestDevice: async () => fakeDev }),
    acquireLocation: async () => ({ ok: false }),
    submitSos: async (payload) => {
      sosCalls.push(payload)
      return { created: true, session: { id: 'sos-fall-1' } }
    },
    onTrigger: () => {},
    getStorage: createMemoryStorage,
  })

  await mgr.connect()

  // ESP32 sends FALL_CONFIRMATION_REQUIRED on FE65
  fakeDev.chars.get(CHAR_BUTTON_EVENT_UUID).emitValue({
    v: 1, type: 'FALL_CONFIRMATION_REQUIRED', seq: 5, ts: 125000, eventId: 'fall-1-125000', timeoutSec: 20,
  })
  assert.equal(mgr.getSnapshot().pendingFallConfirmation.eventId, 'fall-1-125000')
  assert.equal(mgr.getSnapshot().pendingFallConfirmation.timeoutSec, 20)

  // User says I'M OKAY -> writes FALL_OK to FE62, receives FALL_ACK on FE65, and clears prompt
  const respPromise = mgr.respondToFallConfirmation('FALL_OK', 'fall-1-125000')
  await new Promise((r) => setTimeout(r, 15))
  fakeDev.chars.get(CHAR_BUTTON_EVENT_UUID).emitValue({
    v: 1, type: 'BUTTON_EVENT', event: 'FALL_ACK', cmd: 'FALL_OK', eventId: 'fall-1-125000', seq: 6, ts: 125100,
  })
  const ackRes = await respPromise
  assert.equal(ackRes.acked, true)
  assert.equal(mgr.getSnapshot().pendingFallConfirmation, null)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].cmd, 'FALL_OK')
  assert.equal(writes[0].eventId, 'fall-1-125000')

  // Stale eventId must be rejected
  await assert.rejects(() => mgr.respondToFallConfirmation('FALL_OK', 'stale-id'), /No active fall confirmation|Stale/)

  // ESP32 sends AUTOMATIC_FALL_SOS on FE64 after 20s timeout
  fakeDev.chars.get(CHAR_SOS_EVENT_UUID).emitValue({
    v: 1, type: 'SOS_EVENT', seq: 7, ts: 145000, src: 'AUTOMATIC_FALL_SOS', eventId: 'esp32-sos-7',
  })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(sosCalls.length, 1)
  assert.equal(sosCalls[0].trigger_source, 'ble_fall_auto')
  assert.equal(mgr.getSnapshot().lastSosEvent.src, 'AUTOMATIC_FALL_SOS')
})
