import assert from 'node:assert/strict'
import {
  decodeTelemetryPayload,
  isValidSosEvent,
  SequenceTracker,
  PROTOCOL_VERSION,
} from '../../src/devices/ble/telemetryProtocol.js'
import { buildMockTelemetryJson, DEFAULT_MOCK_CHANNELS } from '../../src/devices/ble/mockTelemetry.js'

// 1. Valid 4-channel telemetry decoding
const validJson = buildMockTelemetryJson(DEFAULT_MOCK_CHANNELS, 1, 1000)
const res1 = decodeTelemetryPayload(validJson)
assert.equal(res1.ok, true)
assert.equal(res1.frame.version, PROTOCOL_VERSION)
assert.equal(res1.frame.type, 'SENSOR_TELEMETRY')
assert.equal(res1.frame.sensors.FRONT.distanceCm, 110)
assert.equal(isValidSosEvent(res1), false, 'SENSOR_TELEMETRY must NEVER trigger SOS')

// 2. Null distance & timeout/degraded handling
const degradedJson = buildMockTelemetryJson(
  {
    FRONT: { distanceCm: 100, mode: 'timeout' },
    LEFT: { distanceCm: 80, mode: 'degraded' },
    RIGHT: { distanceCm: 90, mode: 'invalid' },
    DOWNWARD: { distanceCm: 95, mode: 'valid' },
  },
  2,
  2000
)
const res2 = decodeTelemetryPayload(degradedJson)
assert.equal(res2.ok, true)
assert.equal(res2.frame.sensors.FRONT.distanceCm, null)
assert.equal(res2.frame.sensors.FRONT.quality, 'TO')
assert.equal(res2.frame.sensors.LEFT.health, 'DEG')
assert.equal(res2.frame.sensors.RIGHT.quality, 'OOR')

// 3. Protocol version & malformed payload rejection
assert.equal(decodeTelemetryPayload('{"v":99,"type":"SENSOR_TELEMETRY","seq":1,"ts":1,"s":[]}').ok, false)
assert.equal(decodeTelemetryPayload('not-json').ok, false)
assert.equal(decodeTelemetryPayload(12345).ok, false)

// 4. Sequence number deduplication
const seq = new SequenceTracker()
assert.equal(seq.accept(1), true)
assert.equal(seq.accept(1), false) // duplicate
assert.equal(seq.accept(0), false) // out-of-order
assert.equal(seq.accept(2), true)

// 5. Strict SOS_EVENT separation
const sosRes = decodeTelemetryPayload(JSON.stringify({ v: 1, type: 'SOS_EVENT', seq: 5, ts: 5000 }))
assert.equal(sosRes.ok, true)
assert.equal(isValidSosEvent(sosRes), true)

console.log('ALL BLE TELEMETRY UNIT TESTS PASSED (5/5)')
