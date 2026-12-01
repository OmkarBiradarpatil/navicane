// Real-device browser Geolocation acquisition engine (₹0 native Web API)
// Never fabricates coordinates or hardcodes ±10m accuracy.

export function classifyAccuracy(accuracyMeters) {
  if (accuracyMeters == null || !Number.isFinite(accuracyMeters) || accuracyMeters < 0) {
    return { code: 'UNKNOWN', label: 'ACCURACY UNKNOWN', tone: 'warn' }
  }
  if (accuracyMeters <= 10) {
    return { code: 'HIGH', label: 'HIGH ACCURACY', tone: 'ok' }
  }
  if (accuracyMeters <= 30) {
    return { code: 'GOOD', label: 'GOOD ACCURACY', tone: 'ok' }
  }
  if (accuracyMeters <= 100) {
    return { code: 'APPROXIMATE', label: 'APPROXIMATE', tone: 'warn' }
  }
  return { code: 'LOW', label: 'LOW ACCURACY', tone: 'warn' }
}

export function detectBrowserPlatformSource() {
  if (typeof navigator === 'undefined') return 'LAPTOP_BROWSER_GEOLOCATION'
  const ua = navigator.userAgent || ''
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  return isMobile ? 'MOBILE_BROWSER_GEOLOCATION' : 'LAPTOP_BROWSER_GEOLOCATION'
}

export function formatGeolocationError(err) {
  if (!err) return 'Your device could not determine its current location. Check Wi-Fi and operating-system location services.'
  if (err.code === 1) {
    return 'Location permission was denied. Allow location access in your browser settings and try again.'
  }
  if (err.code === 2) {
    return 'Your device could not determine its current location. Check Wi-Fi and operating-system location services.'
  }
  if (err.code === 3) {
    return 'Location acquisition timed out. Retry when your device has a better location signal.'
  }
  return err.message || 'Location acquisition failed.'
}

function isReadingValid(pos) {
  if (!pos || !pos.coords) return false
  const { latitude, longitude, accuracy } = pos.coords
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false
  if (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0)) return false
  return true
}

function pickBestReading(readings) {
  if (!readings.length) return null
  return readings.reduce((best, curr) => {
    const bestAcc = best.coords.accuracy ?? Infinity
    const currAcc = curr.coords.accuracy ?? Infinity
    // Prefer significantly better horizontal accuracy; if within 10m, prefer newer timestamp
    if (currAcc + 10 < bestAcc) return curr
    if (Math.abs(currAcc - bestAcc) <= 10 && (curr.timestamp || 0) > (best.timestamp || 0)) return curr
    return best
  })
}

/**
 * Acquires the best available fresh reading from navigator.geolocation within a bounded window.
 * Cleans up watchPosition listeners immediately on completion or timeout.
 */
export function acquireBestDeviceLocation({
  windowMs = 6000,
  targetAccuracyMeters = 25,
  onStage,
} = {}) {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      resolve({
        ok: false,
        errorCode: 'INSECURE_CONTEXT',
        error: 'Location access requires localhost or a secure HTTPS connection.',
      })
      return
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({
        ok: false,
        errorCode: 'UNSUPPORTED',
        error: 'This browser does not support location capture.',
      })
      return
    }

    onStage && onStage('Requesting permission')

    const readings = []
    let watchId = null
    let settled = false
    let windowTimer = null

    const finish = (outcome) => {
      if (settled) return
      settled = true
      if (windowTimer) clearTimeout(windowTimer)
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId)
        } catch {}
      }
      resolve(outcome)
    }

    const finalizeFromReadings = (fallbackErr) => {
      const best = pickBestReading(readings)
      if (best) {
        onStage && onStage('Validating coordinates')
        const accuracy = typeof best.coords.accuracy === 'number' ? best.coords.accuracy : null
        const quality = classifyAccuracy(accuracy)
        const source = detectBrowserPlatformSource()
        finish({
          ok: true,
          location: {
            latitude: best.coords.latitude,
            longitude: best.coords.longitude,
            accuracy_meters: accuracy,
            captured_at: new Date(best.timestamp || Date.now()).toISOString(),
            source,
            quality,
            readingsCount: readings.length,
          },
        })
      } else {
        finish({
          ok: false,
          errorCode: fallbackErr?.code || 'UNAVAILABLE',
          error: formatGeolocationError(fallbackErr),
        })
      }
    }

    windowTimer = setTimeout(() => finalizeFromReadings({ code: 3 }), windowMs)

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          onStage && onStage('Acquiring location')
          if (isReadingValid(pos)) {
            readings.push(pos)
            const acc = pos.coords.accuracy ?? Infinity
            if (acc <= targetAccuracyMeters) {
              finalizeFromReadings(null)
            }
          }
        },
        (err) => {
          // If permission denied, fail immediately without waiting for timeout
          if (err?.code === 1) {
            finish({
              ok: false,
              errorCode: 'PERMISSION_DENIED',
              error: formatGeolocationError(err),
            })
          } else if (readings.length > 0) {
            finalizeFromReadings(err)
          } else {
            finish({
              ok: false,
              errorCode: err?.code || 'ERROR',
              error: formatGeolocationError(err),
            })
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 20000,
        }
      )
    } catch (err) {
      finish({
        ok: false,
        errorCode: 'EXCEPTION',
        error: formatGeolocationError(err),
      })
    }
  })
}
