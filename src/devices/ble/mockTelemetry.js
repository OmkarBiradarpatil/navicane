// Independent Mock Telemetry Provider for frontend development without physical ESP32 hardware.
// All frames are explicitly tagged as MOCK_SIMULATION and never represented as real ESP32 data.

import { decodeTelemetryPayload } from './telemetryProtocol.js'

export const DEFAULT_MOCK_CHANNELS = {
  FRONT: { distanceCm: 110, mode: 'valid' },
  LEFT: { distanceCm: 85, mode: 'valid' },
  RIGHT: { distanceCm: 140, mode: 'valid' },
  DOWNWARD: { distanceCm: 95, mode: 'valid' },
}

export function buildMockTelemetryJson(channels, seq, nowMs = Date.now()) {
  const mapEntry = (shortId, cfg) => {
    if (cfg.mode === 'timeout') {
      return { id: shortId, cm: null, q: 'TO', h: 'OK', t: nowMs }
    }
    if (cfg.mode === 'invalid') {
      return { id: shortId, cm: null, q: 'OOR', h: 'OK', t: nowMs }
    }
    if (cfg.mode === 'degraded') {
      return { id: shortId, cm: null, q: 'FLT', h: 'DEG', t: nowMs }
    }
    if (cfg.mode === 'stale') {
      return { id: shortId, cm: cfg.distanceCm, q: 'OK', h: 'OK', t: Math.max(0, nowMs - 2000) }
    }
    return { id: shortId, cm: cfg.distanceCm, q: 'OK', h: 'OK', t: nowMs }
  }

  return JSON.stringify({
    v: 1,
    type: 'SENSOR_TELEMETRY',
    seq,
    ts: nowMs,
    s: [
      mapEntry('F', channels.FRONT),
      mapEntry('L', channels.LEFT),
      mapEntry('R', channels.RIGHT),
      mapEntry('D', channels.DOWNWARD),
    ],
  })
}

export function createMockTelemetryController({ onFrame, onError, onStateChange } = {}) {
  let timer = null
  let seq = 0
  let connected = false
  let channels = structuredClone(DEFAULT_MOCK_CHANNELS)

  const emitOnce = (injectMalformed = false) => {
    if (!connected) return
    seq += 1
    if (injectMalformed) {
      const res = decodeTelemetryPayload('{"v":1,"type":"SENSOR_TELEMETRY",broken')
      if (!res.ok && onError) onError(res.error)
      return
    }
    const raw = buildMockTelemetryJson(channels, seq, Date.now())
    const decoded = decodeTelemetryPayload(raw)
    if (decoded.ok && onFrame) {
      onFrame({ ...decoded.frame, source: 'MOCK_SIMULATION' })
    } else if (!decoded.ok && onError) {
      onError(decoded.error)
    }
  }

  return {
    connect() {
      if (connected) return
      connected = true
      if (onStateChange) onStateChange('connected')
      emitOnce(false)
      timer = setInterval(() => emitOnce(false), 500)
    },
    disconnect() {
      connected = false
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      if (onStateChange) onStateChange('disconnected')
    },
    setChannel(name, patch) {
      if (!channels[name]) return
      channels[name] = { ...channels[name], ...patch }
    },
    triggerMalformed() {
      emitOnce(true)
    },
    isConnected() {
      return connected
    },
  }
}
