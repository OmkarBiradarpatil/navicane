// Web Bluetooth compatibility wrapper around BleConnectionManager (BLE GATT v1: FE60-FE65).
// Requires a secure context (https / http://localhost / http://127.0.0.1), a user gesture,
// and desktop Google Chrome (or supported Chromium browser).

import { bleConnectionManager } from './bleConnectionManager.js'

export { bleConnectionManager, BLE_STATES, BleConnectionManager, classifyBleError } from './bleConnectionManager.js'

export function bleSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth
}

export async function connectBle({ namePrefix, backendDeviceId } = {}) {
  const snap = await bleConnectionManager.connect({ namePrefix, backendDeviceId })
  return {
    deviceName: snap.deviceName,
    deviceId: snap.deviceId,
    connected: snap.isConnected,
    liveTriggers: snap.notificationsSubscribed,
  }
}

export async function connectNavicaneTelemetry({ namePrefix = '', backendDeviceId = null } = {}) {
  const snap = await bleConnectionManager.connect({ namePrefix, backendDeviceId })
  return {
    deviceName: snap.deviceName,
    disconnect: () => bleConnectionManager.disconnect(),
  }
}
