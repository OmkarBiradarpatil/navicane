// Web Bluetooth transport for a local BLE SOS button (one-way: device -> app).
// Requires a secure context (https/localhost), a user gesture, and a Chromium
// browser (Chrome/Edge/Android). Not available in Safari/iOS or Firefox.
import { fireTrigger, registerConnection, unregisterConnection } from '../deviceManager.js'
import {
  NAVICANE_SERVICE_UUID,
  CHAR_SENSOR_TELEMETRY_UUID,
  CHAR_DEVICE_STATUS_UUID,
  CHAR_SOS_EVENT_UUID,
  decodeTelemetryPayload,
  isValidSosEvent,
  SequenceTracker,
} from './telemetryProtocol.js'

export function bleSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth
}

// filter options:
//   namePrefix   – only show devices whose name starts with this (e.g. "Navicane")
//   service      – only show devices advertising this GATT service UUID
//   characteristic – notify characteristic for live button-press events
// If both namePrefix and service are blank, we fall back to acceptAllDevices
// (shows everything nearby — useful for testing without real hardware).
export async function connectBle({ service, characteristic, namePrefix } = {}) {
  if (!bleSupported()) { const e = new Error('unsupported'); e.code = 'UNSUPPORTED'; throw e }

  const filters = []
  if (service) filters.push({ services: [service] })
  if (namePrefix) filters.push({ namePrefix })

  const options = filters.length
    ? { filters, optionalServices: service ? [service] : [] }
    : { acceptAllDevices: true, optionalServices: service ? [service] : [] }

  const device = await navigator.bluetooth.requestDevice(options)
  const deviceName = device.name || 'Bluetooth device'

  let connected = false
  let notifyChar = null
  try {
    const gatt = await device.gatt.connect()
    connected = true
    if (service && characteristic) {
      const svc = await gatt.getPrimaryService(service)
      notifyChar = await svc.getCharacteristic(characteristic)
      const sosSeq = new SequenceTracker()
      await notifyChar.startNotifications()
      notifyChar.addEventListener('characteristicvaluechanged', (ev) => {
        const decoded = decodeTelemetryPayload(ev?.target?.value)
        if (isValidSosEvent(decoded) && sosSeq.accept(decoded.frame.seq)) {
          fireTrigger('bluetooth', { deviceName, seq: decoded.frame.seq })
        }
      })
    }
  } catch {
    // Selected but wouldn't open a GATT link — still counts as paired for testing.
  }

  const onDisconnect = () => unregisterConnection('bluetooth')
  try { device.addEventListener('gattserverdisconnected', onDisconnect) } catch {}

  registerConnection('bluetooth', {
    meta: { deviceName, connected, liveTriggers: !!notifyChar },
    disconnect: () => {
      try { if (notifyChar) notifyChar.stopNotifications() } catch {}
      try { device.removeEventListener('gattserverdisconnected', onDisconnect) } catch {}
      try { if (device.gatt && device.gatt.connected) device.gatt.disconnect() } catch {}
    },
  })

  return { deviceName, connected, liveTriggers: !!notifyChar }
}

/**
 * Connects to a NAVICANE ESP32 GATT server for live SENSOR_TELEMETRY,
 * DEVICE_STATUS, and validated SOS_EVENT streams.
 */
export async function connectNavicaneTelemetry({
  namePrefix = 'Navicane',
  onTelemetry,
  onStatus,
  onSos,
  onError,
  onStateChange,
} = {}) {
  if (!bleSupported()) {
    const err = new Error('Web Bluetooth is not supported in this browser (requires Chromium on Desktop/Android over HTTPS/localhost).')
    err.code = 'UNSUPPORTED'
    throw err
  }

  if (onStateChange) onStateChange('connecting')

  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: [NAVICANE_SERVICE_UUID] }, { namePrefix }],
    optionalServices: [NAVICANE_SERVICE_UUID],
  })

  const deviceName = device.name || 'Navicane-Cane'
  const gatt = await device.gatt.connect()
  const service = await gatt.getPrimaryService(NAVICANE_SERVICE_UUID)

  const telemetrySeq = new SequenceTracker()
  const sosSeq = new SequenceTracker()
  const cleanups = []

  const subscribeChar = async (uuid, handler) => {
    try {
      const ch = await service.getCharacteristic(uuid)
      await ch.startNotifications()
      ch.addEventListener('characteristicvaluechanged', handler)
      cleanups.push(() => {
        try { ch.removeEventListener('characteristicvaluechanged', handler) } catch {}
        try { ch.stopNotifications() } catch {}
      })
    } catch (e) {
      if (onError) onError(`Characteristic ${uuid} unavailable: ${e?.message || e}`)
    }
  }

  await subscribeChar(CHAR_SENSOR_TELEMETRY_UUID, (ev) => {
    const decoded = decodeTelemetryPayload(ev?.target?.value)
    if (!decoded.ok) {
      if (onError) onError(`Telemetry rejected: ${decoded.error}`)
      return
    }
    if (decoded.frame.type !== 'SENSOR_TELEMETRY') return
    if (!telemetrySeq.accept(decoded.frame.seq)) return
    if (onTelemetry) onTelemetry({ ...decoded.frame, source: 'ESP32_BLE' })
  })

  await subscribeChar(CHAR_DEVICE_STATUS_UUID, (ev) => {
    const decoded = decodeTelemetryPayload(ev?.target?.value)
    if (decoded.ok && decoded.frame.type === 'DEVICE_STATUS' && onStatus) {
      onStatus(decoded.frame)
    }
  })

  await subscribeChar(CHAR_SOS_EVENT_UUID, (ev) => {
    const decoded = decodeTelemetryPayload(ev?.target?.value)
    if (isValidSosEvent(decoded) && sosSeq.accept(decoded.frame.seq)) {
      fireTrigger('bluetooth', { deviceName, seq: decoded.frame.seq })
      if (onSos) onSos(decoded.frame)
    }
  })

  const onDisconnect = () => {
    cleanups.forEach((fn) => fn())
    if (onStateChange) onStateChange('disconnected')
  }
  device.addEventListener('gattserverdisconnected', onDisconnect)

  if (onStateChange) onStateChange('connected')

  return {
    deviceName,
    disconnect: () => {
      try { device.removeEventListener('gattserverdisconnected', onDisconnect) } catch {}
      cleanups.forEach((fn) => fn())
      try { if (device.gatt?.connected) device.gatt.disconnect() } catch {}
      if (onStateChange) onStateChange('disconnected')
    },
  }
}
