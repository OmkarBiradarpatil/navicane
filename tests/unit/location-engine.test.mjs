import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyAccuracy, formatGeolocationError, acquireBestDeviceLocation } from '../../src/services/locationEngine.js'

test('classifyAccuracy returns honest quality classifications', () => {
  assert.equal(classifyAccuracy(5).label, 'HIGH ACCURACY')
  assert.equal(classifyAccuracy(20).label, 'GOOD ACCURACY')
  assert.equal(classifyAccuracy(55).label, 'APPROXIMATE')
  assert.equal(classifyAccuracy(250).label, 'LOW ACCURACY')
  assert.equal(classifyAccuracy(null).label, 'ACCURACY UNKNOWN')
})

test('formatGeolocationError returns explicit messages for all error codes', () => {
  assert.match(formatGeolocationError({ code: 1 }), /permission was denied/i)
  assert.match(formatGeolocationError({ code: 2 }), /could not determine/i)
  assert.match(formatGeolocationError({ code: 3 }), /timed out/i)
})

test('acquireBestDeviceLocation selects best accuracy reading and cleans up watch', async () => {
  let clearedId = null
  const prevWindow = globalThis.window
  const prevNav = globalThis.navigator
  globalThis.window = { isSecureContext: true }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      geolocation: {
        watchPosition(onSuccess) {
          setTimeout(() => onSuccess({ coords: { latitude: 16.0, longitude: 74.0, accuracy: 120 }, timestamp: 1000 }), 10)
          setTimeout(() => onSuccess({ coords: { latitude: 16.1691, longitude: 74.823, accuracy: 12 }, timestamp: 2000 }), 25)
          return 77
        },
        clearWatch(id) {
          clearedId = id
        },
      },
    },
  })

  const res = await acquireBestDeviceLocation({ windowMs: 200, targetAccuracyMeters: 20 })
  assert.equal(res.ok, true)
  assert.equal(res.location.latitude, 16.1691)
  assert.equal(res.location.longitude, 74.823)
  assert.equal(res.location.accuracy_meters, 12)
  assert.equal(res.location.quality.label, 'GOOD ACCURACY')
  assert.equal(res.location.source, 'LAPTOP_BROWSER_GEOLOCATION')
  assert.equal(clearedId, 77)

  globalThis.window = prevWindow
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav })
})
