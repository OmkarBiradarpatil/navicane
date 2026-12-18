// NAVICANE Web Bluetooth Connection Manager (BLE GATT v1: FE60-FE65)
// Handles browser diagnostics, device selection, GATT connection, service/characteristic
// discovery, notification subscriptions, duplicate sequence filtering, real SOS delivery
// to POST /api/v1/sos, offline queue retry, and clean disconnect/reconnect lifecycle.

import { fireTrigger, registerConnection, unregisterConnection } from '../deviceManager.js'
import { navicaneApi } from '../../services/apiClient.js'
import { acquireBestDeviceLocation } from '../../services/locationEngine.js'
import {
  NAVICANE_SERVICE_UUID,
  CHARACTERISTIC_SPECS,
  CHAR_SENSOR_TELEMETRY_UUID,
  CHAR_DEVICE_CONTROL_UUID,
  CHAR_DEVICE_STATUS_UUID,
  CHAR_SOS_EVENT_UUID,
  CHAR_BUTTON_EVENT_UUID,
  decodeTelemetryPayload,
  isValidSosEvent,
  SequenceTracker,
} from './telemetryProtocol.js'

export const BLE_STATES = Object.freeze({
  DISCONNECTED: 'Disconnected',
  WAITING_FOR_PERMISSION: 'Waiting for user permission',
  SELECTING_DEVICE: 'Selecting device',
  CONNECTING: 'Connecting',
  DISCOVERING_SERVICE: 'Discovering service',
  DISCOVERING_CHARACTERISTICS: 'Discovering characteristics',
  SUBSCRIBING_NOTIFICATIONS: 'Subscribing to notifications',
  CONNECTED: 'Connected',
  CONNECTION_LOST: 'Connection lost',
  ERROR: 'Error',
})

const SOS_QUEUE_STORAGE_KEY = 'navicane.ble.sosQueue.v1'

function createInitialCharStates() {
  const map = {}
  for (const spec of CHARACTERISTIC_SPECS) {
    map[spec.key] = {
      key: spec.key,
      uuid: spec.uuid,
      label: spec.label,
      discovered: false,
      subscribed: false,
      writable: false,
      error: null,
    }
  }
  return map
}

function defaultIsSecureContext() {
  if (typeof window === 'undefined') return true
  return Boolean(window.isSecureContext)
}

function defaultGetBluetooth() {
  if (typeof navigator === 'undefined') return null
  return navigator.bluetooth || null
}

function defaultGetStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {}
  return null
}

function readQueue(storage) {
  if (!storage) return []
  try {
    const raw = storage.getItem(SOS_QUEUE_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeQueue(storage, items) {
  if (!storage) return
  try {
    if (items.length) storage.setItem(SOS_QUEUE_STORAGE_KEY, JSON.stringify(items))
    else storage.removeItem(SOS_QUEUE_STORAGE_KEY)
  } catch {}
}

export function classifyBleError(err, stage) {
  if (!err) return { code: 'UNKNOWN_ERROR', message: 'Unknown Bluetooth error.' }
  if (err.code) return { code: err.code, message: err.message || 'Bluetooth error.' }

  const name = err.name || ''
  const msg = err.message || String(err)

  if (name === 'NotFoundError') {
    if (/cancelled|canceled|chooser/i.test(msg)) {
      return {
        code: 'SELECTION_CANCELLED',
        message: 'Device selection was cancelled. Click Connect ESP32 and choose your Navicane cane.',
      }
    }
    if (stage === BLE_STATES.DISCOVERING_SERVICE) {
      return {
        code: 'SERVICE_NOT_FOUND',
        message: `NAVICANE BLE service (${NAVICANE_SERVICE_UUID}) was not found on this device.`,
      }
    }
    if (stage === BLE_STATES.DISCOVERING_CHARACTERISTICS) {
      return {
        code: 'CHARACTERISTIC_NOT_FOUND',
        message: `Required NAVICANE BLE characteristic missing: ${msg}`,
      }
    }
    return {
      code: 'DEVICE_NOT_FOUND',
      message: 'No matching NAVICANE ESP32 found. Ensure the ESP32 is powered on and advertising BLE service FE60.',
    }
  }

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Bluetooth permission was denied. Allow Bluetooth access in Chrome and try again.',
    }
  }

  if (name === 'NetworkError') {
    return {
      code: 'GATT_CONNECTION_FAILED',
      message: 'GATT connection failed or device moved out of range. Keep the ESP32 nearby and retry.',
    }
  }

  if (name === 'InvalidStateError') {
    return {
      code: 'DEVICE_UNAVAILABLE',
      message: 'Bluetooth adapter or GATT server is unavailable. Check that Windows Bluetooth is turned on.',
    }
  }

  return {
    code: stage === BLE_STATES.SUBSCRIBING_NOTIFICATIONS ? 'NOTIFICATION_SUBSCRIPTION_FAILED' : 'BLE_ERROR',
    message: msg,
  }
}

export class BleConnectionManager {
  constructor(deps = {}) {
    this.getBluetooth = deps.getBluetooth || defaultGetBluetooth
    this.isSecureContext = deps.isSecureContext || defaultIsSecureContext
    this.submitSos = deps.submitSos || ((payload) => navicaneApi.createSos(payload))
    this.acquireLocation = deps.acquireLocation || (() => acquireBestDeviceLocation({ windowMs: 3500, targetAccuracyMeters: 30 }))
    this.getStorage = deps.getStorage || defaultGetStorage
    this.onTrigger = deps.onTrigger || ((extra) => fireTrigger('bluetooth', extra))

    this.listeners = new Set()
    this.device = null
    this.gattServer = null
    this.service = null
    this.characteristics = new Map()
    this.cleanups = []
    this.disconnectListener = null
    this.connectingPromise = null
    this.userInitiatedDisconnect = false
    this.sosInFlight = false

    this.seqTrackers = {
      telemetry: new SequenceTracker(),
      environment: new SequenceTracker(),
      status: new SequenceTracker(),
      sos: new SequenceTracker(),
      button: new SequenceTracker(),
    }
    this.seenAlertEventIds = new Set()

    this.state = {
      connectionState: BLE_STATES.DISCONNECTED,
      firstFailingStage: null,
      errorCode: null,
      errorMessage: '',
      deviceName: '',
      deviceId: '',
      serviceDiscovered: false,
      characteristics: createInitialCharStates(),
      notificationsSubscribed: false,
      lastEvent: null,
      lastEventAt: null,
      lastTelemetry: null,
      lastEnvironmentState: null,
      lastDeviceStatus: null,
      lastButtonEvent: null,
      lastAlertEvent: null,
      recentAlertEvents: [],
      pendingFallConfirmation: null,
      lastFallAck: null,
      lastSosEvent: null,
      backendSosStatus: 'IDLE', // IDLE | SENDING | PERSISTED | QUEUED_OFFLINE | ERROR
      backendSosSessionId: null,
      backendSosError: '',
      queuedSosCount: readQueue(this.getStorage()).length,
    }
  }

  getSnapshot() {
    return {
      ...this.state,
      characteristics: { ...this.state.characteristics },
      isConnected: this.state.connectionState === BLE_STATES.CONNECTED,
      canReconnect: Boolean(this.device),
    }
  }

  subscribe(listener) {
    this.listeners.add(listener)
    try { listener(this.getSnapshot()) } catch {}
    return () => this.listeners.delete(listener)
  }

  _emit() {
    const snap = this.getSnapshot()
    this.listeners.forEach((fn) => {
      try { fn(snap) } catch {}
    })
  }

  _patch(patch) {
    this.state = { ...this.state, ...patch }
    this._emit()
  }

  async diagnoseEnvironment() {
    const secure = Boolean(this.isSecureContext())
    const bt = this.getBluetooth()
    const hasBluetooth = Boolean(bt && typeof bt.requestDevice === 'function')
    let adapterAvailable = null

    if (hasBluetooth && typeof bt.getAvailability === 'function') {
      try {
        adapterAvailable = await bt.getAvailability()
      } catch {
        adapterAvailable = null
      }
    }

    let firstFailingStage = null
    let message = 'Desktop Chrome Web Bluetooth prerequisites satisfied.'
    if (!secure) {
      firstFailingStage = 'SECURE_CONTEXT'
      message = 'Web Bluetooth requires a secure context (http://localhost, http://127.0.0.1, or HTTPS). LAN IP HTTP URLs are blocked by Chrome.'
    } else if (!hasBluetooth) {
      firstFailingStage = 'UNSUPPORTED_BROWSER'
      message = 'Web Bluetooth is unavailable in this browser. Open NAVICANE in desktop Google Chrome (or Edge).'
    } else if (adapterAvailable === false) {
      firstFailingStage = 'BLUETOOTH_ADAPTER_OFF'
      message = 'No Bluetooth adapter is available or Bluetooth is turned off in Windows settings.'
    }

    return {
      ok: !firstFailingStage,
      firstFailingStage,
      message,
      checks: {
        secureContext: secure,
        webBluetoothApi: hasBluetooth,
        adapterAvailable,
      },
    }
  }

  _cleanupGattResources() {
    for (const fn of this.cleanups) {
      try { fn() } catch {}
    }
    this.cleanups = []

    if (this.device && this.disconnectListener) {
      try { this.device.removeEventListener('gattserverdisconnected', this.disconnectListener) } catch {}
    }
    this.disconnectListener = null
    this.characteristics.clear()
    this.service = null
    this.gattServer = null
  }

  async connect({ namePrefix = '', reuseExistingDevice = false, backendDeviceId = null } = {}) {
    if (this.connectingPromise) return this.connectingPromise

    this.connectingPromise = this._connectInternal({ namePrefix, reuseExistingDevice, backendDeviceId })
    try {
      return await this.connectingPromise
    } finally {
      this.connectingPromise = null
    }
  }

  async reconnect({ backendDeviceId = null } = {}) {
    if (!this.device) {
      return this.connect({ reuseExistingDevice: false, backendDeviceId })
    }
    return this.connect({ reuseExistingDevice: true, backendDeviceId })
  }

  async _connectInternal({ namePrefix, reuseExistingDevice, backendDeviceId }) {
    this.userInitiatedDisconnect = false
    this._cleanupGattResources()
    this.seqTrackers.telemetry.reset()
    this.seqTrackers.environment.reset()
    this.seqTrackers.status.reset()
    this.seqTrackers.sos.reset()
    this.seqTrackers.button.reset()

    const diag = await this.diagnoseEnvironment()
    if (!diag.ok) {
      this._patch({
        connectionState: BLE_STATES.ERROR,
        firstFailingStage: diag.firstFailingStage,
        errorCode: diag.firstFailingStage,
        errorMessage: diag.message,
        serviceDiscovered: false,
        notificationsSubscribed: false,
        characteristics: createInitialCharStates(),
      })
      const err = new Error(diag.message)
      err.code = diag.firstFailingStage
      throw err
    }

    const bt = this.getBluetooth()
    let stage = BLE_STATES.WAITING_FOR_PERMISSION

    try {
      let device = reuseExistingDevice ? this.device : null
      if (!device) {
        this._patch({
          connectionState: BLE_STATES.WAITING_FOR_PERMISSION,
          firstFailingStage: null,
          errorCode: null,
          errorMessage: '',
          serviceDiscovered: false,
          notificationsSubscribed: false,
          characteristics: createInitialCharStates(),
        })

        const filter = { services: [NAVICANE_SERVICE_UUID] }
        if (namePrefix && namePrefix.trim()) filter.namePrefix = namePrefix.trim()

        stage = BLE_STATES.SELECTING_DEVICE
        this._patch({ connectionState: BLE_STATES.SELECTING_DEVICE })
        device = await bt.requestDevice({
          filters: [filter],
          optionalServices: [NAVICANE_SERVICE_UUID],
        })
      }

      this.device = device
      const deviceName = device.name || 'Navicane-Cane'
      const deviceId = device.id || ''

      stage = BLE_STATES.CONNECTING
      this._patch({
        connectionState: BLE_STATES.CONNECTING,
        deviceName,
        deviceId,
        serviceDiscovered: false,
        notificationsSubscribed: false,
        characteristics: createInitialCharStates(),
      })

      let gatt = null
      let service = null
      for (let attempt = 1; attempt <= 2; attempt++) {
        stage = BLE_STATES.CONNECTING
        this._patch({ connectionState: BLE_STATES.CONNECTING })
        gatt = await device.gatt.connect()
        if (!gatt || !gatt.connected) {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 300))
            continue
          }
          throw Object.assign(new Error('GATT server did not report connected.'), { name: 'NetworkError' })
        }
        this.gattServer = gatt

        stage = BLE_STATES.DISCOVERING_SERVICE
        this._patch({ connectionState: BLE_STATES.DISCOVERING_SERVICE })
        try {
          service = await gatt.getPrimaryService(NAVICANE_SERVICE_UUID)
          break
        } catch (svcErr) {
          const msg = String(svcErr?.message || '')
          if (attempt < 2 && /disconnected|GATT Server/i.test(msg)) {
            await new Promise((r) => setTimeout(r, 350))
            continue
          }
          throw svcErr
        }
      }
      this.service = service
      this._patch({ serviceDiscovered: true })

      stage = BLE_STATES.DISCOVERING_CHARACTERISTICS
      this._patch({ connectionState: BLE_STATES.DISCOVERING_CHARACTERISTICS })
      const charStates = createInitialCharStates()

      for (const spec of CHARACTERISTIC_SPECS) {
        try {
          const ch = await service.getCharacteristic(spec.uuid)
          this.characteristics.set(spec.key, ch)
          const props = ch.properties || {}
          charStates[spec.key] = {
            ...charStates[spec.key],
            discovered: true,
            writable: Boolean(props.write || props.writeWithoutResponse),
            error: null,
          }
        } catch (err) {
          charStates[spec.key] = {
            ...charStates[spec.key],
            discovered: false,
            error: err?.message || 'Characteristic not found',
          }
          if (spec.required) {
            this._patch({ characteristics: charStates })
            throw Object.assign(new Error(`${spec.label} (${spec.uuid}) not found`), { name: 'NotFoundError' })
          }
        }
      }
      this._patch({ characteristics: charStates })

      stage = BLE_STATES.SUBSCRIBING_NOTIFICATIONS
      this._patch({ connectionState: BLE_STATES.SUBSCRIBING_NOTIFICATIONS })

      const notifySpecs = CHARACTERISTIC_SPECS.filter((s) => s.notify)
      for (const spec of notifySpecs) {
        const ch = this.characteristics.get(spec.key)
        if (!ch) continue
        if (ch.properties && !ch.properties.notify) {
          charStates[spec.key] = {
            ...charStates[spec.key],
            subscribed: false,
            error: 'NOTIFY property missing on characteristic',
          }
          this._patch({ characteristics: { ...charStates } })
          throw new Error(`${spec.label} does not support NOTIFY`)
        }

        const listener = (ev) => this._handleNotification(spec.key, ev, backendDeviceId)
        await ch.startNotifications()
        ch.addEventListener('characteristicvaluechanged', listener)
        this.cleanups.push(() => {
          try { ch.removeEventListener('characteristicvaluechanged', listener) } catch {}
          try { ch.stopNotifications() } catch {}
        })
        charStates[spec.key] = {
          ...charStates[spec.key],
          subscribed: true,
          error: null,
        }
      }

      this.disconnectListener = () => this._handleUnexpectedDisconnect()
      if (typeof device.addEventListener === 'function') {
        device.addEventListener('gattserverdisconnected', this.disconnectListener)
      }

      registerConnection('bluetooth', {
        meta: { deviceName, deviceId, connected: true, liveTriggers: true },
        disconnect: () => {
          if (!this._handlingUnexpectedDisconnect) this.disconnect()
        },
      })

      this._patch({
        connectionState: BLE_STATES.CONNECTED,
        firstFailingStage: null,
        errorCode: null,
        errorMessage: '',
        characteristics: { ...charStates },
        notificationsSubscribed: true,
      })

      // Flush any queued offline SOS events once reconnected
      this.flushOfflineSosQueue().catch(() => {})

      return this.getSnapshot()
    } catch (err) {
      this._cleanupGattResources()
      const classified = classifyBleError(err, stage)
      this._patch({
        connectionState: BLE_STATES.ERROR,
        firstFailingStage: stage,
        errorCode: classified.code,
        errorMessage: classified.message,
        serviceDiscovered: stage !== BLE_STATES.DISCOVERING_SERVICE ? this.state.serviceDiscovered : false,
        notificationsSubscribed: false,
      })
      const outErr = new Error(classified.message)
      outErr.code = classified.code
      outErr.stage = stage
      throw outErr
    }
  }

  _handleUnexpectedDisconnect() {
    this._handlingUnexpectedDisconnect = true
    try {
      this._cleanupGattResources()
      unregisterConnection('bluetooth')
    } finally {
      this._handlingUnexpectedDisconnect = false
    }
    if (this.userInitiatedDisconnect) {
      this._patch({
        connectionState: BLE_STATES.DISCONNECTED,
        notificationsSubscribed: false,
      })
      return
    }
    this._patch({
      connectionState: BLE_STATES.CONNECTION_LOST,
      firstFailingStage: 'GATT_LINK',
      errorCode: 'CONNECTION_LOST',
      errorMessage: 'BLE GATT connection to ESP32 was lost. Click Reconnect ESP32 once the cane is in range.',
      notificationsSubscribed: false,
      characteristics: createInitialCharStates(),
      serviceDiscovered: false,
    })
  }

  disconnect() {
    this.userInitiatedDisconnect = true
    const gatt = this.device?.gatt
    this._cleanupGattResources()
    try {
      if (gatt && gatt.connected) gatt.disconnect()
    } catch {}
    unregisterConnection('bluetooth')
    this._patch({
      connectionState: BLE_STATES.DISCONNECTED,
      firstFailingStage: null,
      errorCode: null,
      errorMessage: '',
      serviceDiscovered: false,
      notificationsSubscribed: false,
      characteristics: createInitialCharStates(),
    })
  }

  async sendControl(commandPayload) {
    if (this.state.connectionState !== BLE_STATES.CONNECTED) {
      throw new Error('ESP32 is not connected.')
    }
    const ch = this.characteristics.get('DEVICE_CONTROL')
    if (!ch) throw new Error('FE62 DEVICE_CONTROL characteristic not discovered.')
    const json = typeof commandPayload === 'string' ? commandPayload : JSON.stringify(commandPayload)
    const bytes = new TextEncoder().encode(json)
    if (bytes.byteLength > 256) {
      throw new Error('Control payload exceeds 256-byte BLE protocol limit.')
    }
    if (typeof ch.writeValueWithResponse === 'function' && ch.properties?.write) {
      await ch.writeValueWithResponse(bytes)
    } else if (typeof ch.writeValueWithoutResponse === 'function' && ch.properties?.writeWithoutResponse) {
      await ch.writeValueWithoutResponse(bytes)
    } else if (typeof ch.writeValue === 'function') {
      await ch.writeValue(bytes)
    } else {
      throw new Error('FE62 DEVICE_CONTROL does not support BLE writes.')
    }
  }

  async respondToFallConfirmation(cmd, expectedEventId = null) {
    if (cmd !== 'FALL_OK' && cmd !== 'FALL_SOS') {
      throw new Error(`Unsupported fall confirmation command: ${cmd}`)
    }
    const pending = this.state.pendingFallConfirmation
    if (!pending) {
      throw new Error('No active fall confirmation event.')
    }
    if (expectedEventId && pending.eventId !== expectedEventId) {
      throw new Error('Stale fall event ID.')
    }
    const activeEventId = pending.eventId
    await this.sendControl({
      v: 1,
      type: 'DEVICE_CONTROL',
      cmd,
      eventId: activeEventId,
    })

    // Wait briefly for ESP32 FALL_ACK on FE65
    const acked = await new Promise((resolve) => {
      const existing = this.state.lastFallAck
      if (existing && existing.eventId === activeEventId && existing.cmd === cmd) {
        resolve(true)
        return
      }
      let done = false
      const timer = setTimeout(() => {
        if (done) return
        done = true
        unsub()
        resolve(false)
      }, 2500)
      const unsub = this.subscribe((snap) => {
        const ack = snap.lastFallAck
        if (!done && ack && ack.eventId === activeEventId && ack.cmd === cmd) {
          done = true
          clearTimeout(timer)
          unsub()
          resolve(true)
        }
      })
    })

    if (this.state.pendingFallConfirmation?.eventId === activeEventId) {
      this._patch({ pendingFallConfirmation: null })
    }
    return { ok: true, acked, eventId: activeEventId, cmd }
  }

  async resetDeviceToNormal() {
    this._patch({
      pendingFallConfirmation: null,
      backendSosStatus: 'IDLE',
      backendSosSessionId: null,
      backendSosError: '',
      lastSosEvent: null,
    })
    if (this.state.connectionState === BLE_STATES.CONNECTED) {
      try {
        await this.sendControl({
          v: PROTOCOL_VERSION,
          type: 'DEVICE_CONTROL',
          cmd: 'RESET_NORMAL',
          ts: Date.now(),
        })
      } catch {
        // Ignore BLE write failure if disconnected; local state is still reset
      }
    }
  }

  _handleNotification(charKey, ev, backendDeviceId) {
    const rawValue = ev?.target?.value
    const decoded = decodeTelemetryPayload(rawValue)
    const receivedAt = new Date().toISOString()

    if (!decoded.ok) {
      this._patch({
        lastEvent: { type: 'MALFORMED', error: decoded.error, charKey },
        lastEventAt: receivedAt,
      })
      return
    }

    const frame = decoded.frame

    if (charKey === 'SENSOR_TELEMETRY') {
      if (frame.type === 'ENVIRONMENT_STATE') {
        if (!this.seqTrackers.environment.accept(frame.seq)) return
        this._patch({
          lastEnvironmentState: { ...frame, source: 'PHYSICAL_ESP32_BLE' },
          lastEvent: { type: frame.type, seq: frame.seq, ts: frame.deviceTimestampMs },
          lastEventAt: receivedAt,
        })
        return
      }
      if (frame.type !== 'SENSOR_TELEMETRY') return
      if (!this.seqTrackers.telemetry.accept(frame.seq)) return
      this._patch({
        lastTelemetry: { ...frame, source: 'PHYSICAL_ESP32_BLE' },
        lastEvent: { type: frame.type, seq: frame.seq, ts: frame.deviceTimestampMs },
        lastEventAt: receivedAt,
      })
      return
    }

    if (charKey === 'DEVICE_STATUS') {
      if (frame.type !== 'DEVICE_STATUS') return
      if (!this.seqTrackers.status.accept(frame.seq)) return
      this._patch({
        lastDeviceStatus: frame.payload,
        lastEvent: { type: frame.type, seq: frame.seq, ts: frame.deviceTimestampMs },
        lastEventAt: receivedAt,
      })
      return
    }

    if (charKey === 'BUTTON_EVENT') {
      if (!this.seqTrackers.button.accept(frame.seq)) return
      if (frame.type === 'BUTTON_EVENT' && frame.payload?.event === 'FALL_ACK') {
        const ack = {
          cmd: frame.payload.cmd || '',
          eventId: frame.payload.eventId || '',
          seq: frame.seq,
          receivedAt,
        }
        const clearPending =
          this.state.pendingFallConfirmation &&
          this.state.pendingFallConfirmation.eventId === ack.eventId
        this._patch({
          lastFallAck: ack,
          pendingFallConfirmation: clearPending ? null : this.state.pendingFallConfirmation,
          lastEvent: { type: 'FALL_ACK', seq: frame.seq, ts: frame.deviceTimestampMs },
          lastEventAt: receivedAt,
        })
        return
      }
      if (frame.type === 'ALERT_EVENT') {
        const p = frame.payload || {}
        const eventId = p.eventId || `evt-${frame.seq}`
        if (this.seenAlertEventIds.has(eventId)) return
        this.seenAlertEventIds.add(eventId)
        if (this.seenAlertEventIds.size > 100) {
          const oldest = this.seenAlertEventIds.values().next().value
          this.seenAlertEventIds.delete(oldest)
        }
        const alertEvt = {
          eventId,
          event: String(p.event || ''),
          dir: String(p.dir || 'NONE'),
          sev: String(p.sev || 'INFO'),
          valid: Boolean(p.valid ?? true),
          conf: typeof p.conf === 'number' ? p.conf : 0,
          seq: frame.seq,
          ts: frame.deviceTimestampMs,
          receivedAt,
        }
        this._patch({
          lastAlertEvent: alertEvt,
          recentAlertEvents: [alertEvt, ...(this.state.recentAlertEvents || [])].slice(0, 12),
          lastEvent: { type: 'ALERT_EVENT', event: alertEvt.event, dir: alertEvt.dir, seq: frame.seq, ts: frame.deviceTimestampMs },
          lastEventAt: receivedAt,
        })
        return
      }
      if (frame.type === 'FALL_CONFIRMATION_REQUIRED') {
        const eventId = frame.payload?.eventId || `fall-${frame.seq}`
        if (this.state.pendingFallConfirmation?.eventId === eventId) return
        const timeoutSec = Number(frame.payload?.timeoutSec) || 20
        this._patch({
          pendingFallConfirmation: {
            eventId,
            timeoutSec,
            seq: frame.seq,
            receivedAt,
            expiresAt: Date.now() + timeoutSec * 1000,
          },
          lastEvent: { type: frame.type, seq: frame.seq, ts: frame.deviceTimestampMs },
          lastEventAt: receivedAt,
        })
        return
      }
      if (frame.type !== 'BUTTON_EVENT') return
      this._patch({
        lastButtonEvent: frame.payload,
        lastEvent: { type: frame.type, seq: frame.seq, ts: frame.deviceTimestampMs },
        lastEventAt: receivedAt,
      })
      return
    }

    if (charKey === 'SOS_EVENT') {
      if (!isValidSosEvent(decoded)) return
      if (!this.seqTrackers.sos.accept(frame.seq)) return

      const sosSource = frame.payload?.src || 'PHYSICAL_SOS'
      const sosEvent = {
        ...frame.payload,
        src: sosSource,
        seq: frame.seq,
        ts: frame.deviceTimestampMs,
        receivedAt,
        deviceName: this.state.deviceName,
        deviceId: this.state.deviceId,
      }
      this._patch({
        pendingFallConfirmation: null,
        lastSosEvent: sosEvent,
        lastEvent: { type: 'SOS_EVENT', seq: frame.seq, ts: frame.deviceTimestampMs, src: sosSource },
        lastEventAt: receivedAt,
      })
      this._deliverSosToBackend(sosEvent, backendDeviceId)
    }
  }

  async _deliverSosToBackend(sosEvent, backendDeviceId) {
    const idempotencyKey = `ble-${this.state.deviceId || this.state.deviceName || 'esp32'}-${sosEvent.eventId || sosEvent.seq}`
    this._patch({ backendSosStatus: 'SENDING', backendSosError: '' })

    let locationPayload = null
    try {
      const gps = await this.acquireLocation()
      if (gps?.ok && gps.location) {
        locationPayload = {
          latitude: gps.location.latitude,
          longitude: gps.location.longitude,
          accuracy_meters: gps.location.accuracy_meters,
          captured_at: gps.location.captured_at,
          source: gps.location.source,
        }
      }
    } catch {
      locationPayload = null
    }

    const triggerSource =
      sosEvent.src === 'AUTOMATIC_FALL_SOS'
        ? 'ble_fall_auto'
        : sosEvent.src === 'MANUAL_APP_SOS'
          ? 'ble_fall_manual'
          : 'ble_button'

    const requestPayload = {
      device_id: backendDeviceId || null,
      trigger_source: triggerSource,
      idempotency_key: idempotencyKey,
      location: locationPayload,
    }

    try {
      const res = await this.submitSos(requestPayload)
      const session = res?.session || null
      this._patch({
        backendSosStatus: 'PERSISTED',
        backendSosSessionId: session?.id || null,
        backendSosError: '',
      })
      this.onTrigger({
        deviceName: this.state.deviceName,
        deviceId: this.state.deviceId,
        seq: sosEvent.seq,
        eventId: sosEvent.eventId || null,
        sosPersisted: true,
        backendSession: session,
      })
    } catch (err) {
      const storage = this.getStorage()
      const queue = readQueue(storage)
      if (!queue.some((item) => item.idempotency_key === idempotencyKey)) {
        queue.push({ ...requestPayload, queued_at: new Date().toISOString() })
        writeQueue(storage, queue)
      }
      this._patch({
        backendSosStatus: 'QUEUED_OFFLINE',
        backendSosError: err?.message || 'Failed to persist SOS to backend; queued for retry.',
        queuedSosCount: queue.length,
      })
      this.onTrigger({
        deviceName: this.state.deviceName,
        deviceId: this.state.deviceId,
        seq: sosEvent.seq,
        eventId: sosEvent.eventId || null,
        sosPersisted: false,
        sosError: err?.message || 'Backend unreachable',
      })
    }
  }

  async flushOfflineSosQueue() {
    const storage = this.getStorage()
    const queue = readQueue(storage)
    if (!queue.length) {
      this._patch({ queuedSosCount: 0 })
      return { flushed: 0, remaining: 0 }
    }

    const remaining = []
    let flushed = 0
    let lastSessionId = this.state.backendSosSessionId

    for (const item of queue) {
      try {
        const { queued_at, ...payload } = item
        const res = await this.submitSos(payload)
        flushed += 1
        lastSessionId = res?.session?.id || lastSessionId
      } catch {
        remaining.push(item)
      }
    }

    writeQueue(storage, remaining)
    this._patch({
      queuedSosCount: remaining.length,
      backendSosStatus: remaining.length === 0 ? 'PERSISTED' : 'QUEUED_OFFLINE',
      backendSosSessionId: lastSessionId,
      backendSosError: remaining.length === 0 ? '' : 'Some queued SOS events are still waiting for backend connectivity.',
    })
    return { flushed, remaining: remaining.length }
  }
}

export const bleConnectionManager = new BleConnectionManager()
