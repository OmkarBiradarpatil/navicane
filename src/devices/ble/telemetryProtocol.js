// NAVICANE BLE Telemetry Protocol Decoder & Validator (Protocol v1)
// Strictly separates SENSOR_TELEMETRY, DEVICE_STATUS, BUTTON_EVENT, and SOS_EVENT.

export const PROTOCOL_VERSION = 1

export const NAVICANE_SERVICE_UUID = '0000fe60-6e61-7669-6361-6e6500000000'
export const CHAR_SENSOR_TELEMETRY_UUID = '0000fe61-6e61-7669-6361-6e6500000000'
export const CHAR_DEVICE_CONTROL_UUID = '0000fe62-6e61-7669-6361-6e6500000000'
export const CHAR_DEVICE_STATUS_UUID = '0000fe63-6e61-7669-6361-6e6500000000'
export const CHAR_SOS_EVENT_UUID = '0000fe64-6e61-7669-6361-6e6500000000'
export const CHAR_BUTTON_EVENT_UUID = '0000fe65-6e61-7669-6361-6e6500000000'

export const CHARACTERISTIC_SPECS = Object.freeze([
  { key: 'SENSOR_TELEMETRY', uuid: CHAR_SENSOR_TELEMETRY_UUID, label: 'FE61 SENSOR_TELEMETRY', notify: true, write: false, required: true },
  { key: 'DEVICE_CONTROL',   uuid: CHAR_DEVICE_CONTROL_UUID,   label: 'FE62 DEVICE_CONTROL',   notify: false, write: true, required: true },
  { key: 'DEVICE_STATUS',    uuid: CHAR_DEVICE_STATUS_UUID,    label: 'FE63 DEVICE_STATUS',    notify: true, write: false, required: true },
  { key: 'SOS_EVENT',        uuid: CHAR_SOS_EVENT_UUID,        label: 'FE64 SOS_EVENT',        notify: true, write: false, required: true },
  { key: 'BUTTON_EVENT',     uuid: CHAR_BUTTON_EVENT_UUID,     label: 'FE65 BUTTON_EVENT',     notify: true, write: false, required: true },
])

export const MESSAGE_TYPES = Object.freeze([
  'SENSOR_TELEMETRY',
  'ENVIRONMENT_STATE',
  'ALERT_STATE',
  'ALERT_EVENT',
  'FEEDBACK_STATUS',
  'ACTUATOR_STATUS',
  'DEVICE_STATUS',
  'BUTTON_EVENT',
  'FALL_CONFIRMATION_REQUIRED',
  'SOS_EVENT',
  'ASSISTANT_EVENT',
  'DEVICE_CONTROL',
])

export const CHANNEL_MAP = Object.freeze({
  F: 'FRONT',
  L: 'LEFT',
  R: 'RIGHT',
  D: 'DOWNWARD',
})

const VALID_QUALITIES = new Set(['OK', 'OOR', 'TO', 'FLT', 'UNINIT'])
const VALID_HEALTH = new Set(['OK', 'DEG'])

/**
 * Decodes raw BLE payload (DataView, Uint8Array, or string) into a validated frame.
 */
export function decodeTelemetryPayload(rawInput) {
  let text = ''
  try {
    if (typeof rawInput === 'string') {
      text = rawInput
    } else if (rawInput instanceof DataView) {
      const bytes = new Uint8Array(rawInput.buffer, rawInput.byteOffset, rawInput.byteLength)
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } else if (rawInput instanceof Uint8Array) {
      text = new TextDecoder('utf-8', { fatal: true }).decode(rawInput)
    } else {
      return { ok: false, error: 'UNSUPPORTED_PAYLOAD_TYPE' }
    }
  } catch {
    return { ok: false, error: 'UTF8_DECODE_ERROR' }
  }

  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'MALFORMED_JSON' }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'INVALID_FRAME_OBJECT' }
  }

  if (parsed.v !== PROTOCOL_VERSION) {
    return { ok: false, error: `UNSUPPORTED_VERSION:${String(parsed.v)}` }
  }

  if (!MESSAGE_TYPES.includes(parsed.type)) {
    return { ok: false, error: `UNKNOWN_MESSAGE_TYPE:${String(parsed.type)}` }
  }

  if (!Number.isInteger(parsed.seq) || parsed.seq < 0) {
    return { ok: false, error: 'INVALID_SEQUENCE_NUMBER' }
  }

  if (typeof parsed.ts !== 'number' || !Number.isFinite(parsed.ts) || parsed.ts < 0) {
    return { ok: false, error: 'INVALID_TIMESTAMP' }
  }

  if (parsed.type === 'SENSOR_TELEMETRY') {
    if (!Array.isArray(parsed.s)) {
      return { ok: false, error: 'MISSING_SENSOR_ARRAY' }
    }
    const sensors = {}
    for (const item of parsed.s) {
      if (!item || typeof item !== 'object') {
        return { ok: false, error: 'INVALID_SENSOR_ENTRY' }
      }
      const channelName = CHANNEL_MAP[item.id]
      if (!channelName) {
        return { ok: false, error: `UNKNOWN_SENSOR_ID:${String(item.id)}` }
      }
      if (item.cm !== null && (typeof item.cm !== 'number' || !Number.isFinite(item.cm) || item.cm < 0)) {
        return { ok: false, error: `INVALID_DISTANCE:${channelName}` }
      }
      if (!VALID_QUALITIES.has(item.q)) {
        return { ok: false, error: `INVALID_QUALITY:${String(item.q)}` }
      }
      if (!VALID_HEALTH.has(item.h)) {
        return { ok: false, error: `INVALID_HEALTH:${String(item.h)}` }
      }
      if (typeof item.t !== 'number' || !Number.isFinite(item.t) || item.t < 0) {
        return { ok: false, error: `INVALID_SENSOR_TIMESTAMP:${channelName}` }
      }
      sensors[channelName] = {
        channel: channelName,
        distanceCm: item.cm,
        quality: item.q,
        health: item.h,
        timestampMs: item.t,
      }
    }
    return {
      ok: true,
      frame: {
        version: parsed.v,
        type: parsed.type,
        seq: parsed.seq,
        deviceTimestampMs: parsed.ts,
        sensors,
      },
    }
  }

  return {
    ok: true,
    frame: {
      version: parsed.v,
      type: parsed.type,
      seq: parsed.seq,
      deviceTimestampMs: parsed.ts,
      payload: parsed,
    },
  }
}

/**
 * Tracks monotonic sequence numbers to reject duplicate or out-of-order frames.
 */
export class SequenceTracker {
  constructor() {
    this.lastSeq = -1
  }

  accept(seq) {
    if (!Number.isInteger(seq) || seq < 0) return false
    if (seq <= this.lastSeq) return false
    this.lastSeq = seq
    return true
  }

  reset() {
    this.lastSeq = -1
  }
}

/**
 * Strict SOS gate: only a validated SOS_EVENT frame may trigger emergency SOS.
 */
export function isValidSosEvent(decodedResult) {
  return Boolean(
    decodedResult &&
    decodedResult.ok &&
    decodedResult.frame &&
    decodedResult.frame.type === 'SOS_EVENT'
  )
}

export function isValidButtonEvent(decodedResult) {
  return Boolean(
    decodedResult &&
    decodedResult.ok &&
    decodedResult.frame &&
    decodedResult.frame.type === 'BUTTON_EVENT'
  )
}

export function isValidDeviceStatus(decodedResult) {
  return Boolean(
    decodedResult &&
    decodedResult.ok &&
    decodedResult.frame &&
    decodedResult.frame.type === 'DEVICE_STATUS'
  )
}
