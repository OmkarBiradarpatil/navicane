import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  FlaskConical,
  Wifi,
  Battery,
  BatteryCharging,
  Activity,
  Layers,
  MapPin,
  Settings,
  Radio,
  Footprints,
  Droplet,
  AlertTriangle,
  Headphones,
  Clapperboard,
  Play,
  Square,
  Check,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { AppHeader, TabBar } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import { acquireBestDeviceLocation } from '../../services/locationEngine.js'
import NavicaneMap from '../../components/maps/NavicaneMap.jsx'
import Esp32Graphic from './Esp32Graphic.jsx'
import './virtual-lab.css'

export default function VirtualDeviceLab() {
  // --- Sensor States ---
  const [obstacleDistance, setObstacleDistance] = useState(120)
  const [fallDetected, setFallDetected] = useState(false)
  const [waterDetected, setWaterDetected] = useState(false)
  const [batteryLevel, setBatteryLevel] = useState(85)

  // --- System Uptime State (Live ticker) ---
  const [uptimeSeconds, setUptimeSeconds] = useState(1476) // starts at 00:24:36

  // --- Event Timeline State ---
  const [timeline, setTimeline] = useState([
    {
      id: 'init-1',
      time: '10:24:12',
      badge: 'SYSTEM',
      badgeClass: 'vlab-timeline-badge-info',
      text: 'Virtual Device Lab initialized. NAV-VIRTUAL-001 connected in simulation mode.',
    },
    {
      id: 'init-2',
      time: '10:24:36',
      badge: 'TELEMETRY',
      badgeClass: 'vlab-timeline-badge-success',
      text: 'Baseline sensors calibrated: Ultrasonic 120 cm, IMU Stable, Soil Moisture Dry.',
    },
  ])

  // --- Scenario Execution State ---
  const [scenarioRunning, setScenarioRunning] = useState(false)
  const [scenarioStep, setScenarioStep] = useState(0)
  const scenarioTimersRef = useRef([])

  // --- Audio / Voice Assistant Status ---
  const [assistantSpeaking, setAssistantSpeaking] = useState(false)
  const [sosActive, setSosActive] = useState(false)
  const [backendDeviceId, setBackendDeviceId] = useState(null)
  const [backendDeviceIdentifier, setBackendDeviceIdentifier] = useState('NAV-VIRTUAL-001')
  const [seq, setSeq] = useState(1)
  const [lastSessionId, setLastSessionId] = useState(null)

  // --- Configurable Simulated GPS State ---
  const [simLat, setSimLat] = useState('16.1691')
  const [simLon, setSimLon] = useState('74.8230')
  const [locError, setLocError] = useState('')
  const [pipelineStatus, setPipelineStatus] = useState('READY')
  const [locationOrigin, setLocationOrigin] = useState('manual_simulation') // 'manual_simulation' | 'browser_geolocation'
  const [capturedMeta, setCapturedMeta] = useState(null)
  const [captureState, setCaptureState] = useState('IDLE') // 'IDLE' | 'CAPTURING' | 'CAPTURED' | 'ERROR'
  const [captureStage, setCaptureStage] = useState('')
  const [captureError, setCaptureError] = useState('')

  const validateCoordinates = useCallback((latVal, lonVal) => {
    const latStr = String(latVal).trim()
    const lonStr = String(lonVal).trim()
    if (!latStr || !lonStr) {
      return { valid: false, error: 'Latitude and longitude are required for simulated GPS.' }
    }
    const lat = Number(latStr)
    const lon = Number(lonStr)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { valid: false, error: 'Coordinates must be valid finite numbers.' }
    }
    if (lat < -90 || lat > 90) {
      return { valid: false, error: 'Latitude must be between -90 and +90.' }
    }
    if (lon < -180 || lon > 180) {
      return { valid: false, error: 'Longitude must be between -180 and +180.' }
    }
    return { valid: true, lat, lon, error: '' }
  }, [])

  // Uptime Clock Ticker
  useEffect(() => {
    const timer = setInterval(() => {
      setUptimeSeconds((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Format seconds to HH:MM:SS
  const formatUptime = (totalSeconds) => {
    const hrs = Math.floor(totalSeconds / 3600)
    const mins = Math.floor((totalSeconds % 3600) / 60)
    const secs = totalSeconds % 60
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  // Get current local time formatted HH:MM:SS
  const getCurrentTime = () => {
    const now = new Date()
    return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`
  }

  // Add event helper
  const addEvent = useCallback((badge, text, badgeClass = 'vlab-timeline-badge-info') => {
    setTimeline((prev) => [
      {
        id: `ev-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        time: getCurrentTime(),
        badge,
        badgeClass,
        text,
      },
      ...prev.slice(0, 49),
    ])
  }, [])

  // Clean up scenario timers on unmount
  useEffect(() => {
    return () => {
      scenarioTimersRef.current.forEach((t) => clearTimeout(t))
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  // Connect or register device on FastAPI backend
  useEffect(() => {
    let mounted = true
    navicaneApi.listDevices().then((devices) => {
      if (!mounted) return
      if (devices && devices.length > 0) {
        setBackendDeviceId(devices[0].id)
        setBackendDeviceIdentifier(devices[0].device_identifier)
        addEvent('DEVICE', `Connected to backend device: ${devices[0].device_identifier} (${devices[0].label}).`, 'vlab-timeline-badge-success')
      } else {
        navicaneApi.pairDevice({ device_identifier: 'NAV-VIRTUAL-001', label: 'Virtual ESP32 Device (Simulated)' })
          .then((dev) => {
            if (!mounted) return
            setBackendDeviceId(dev.id)
            setBackendDeviceIdentifier(dev.device_identifier)
            addEvent('DEVICE', `Registered simulated device: ${dev.device_identifier} on backend.`, 'vlab-timeline-badge-success')
          })
          .catch(() => {})
      }
    }).catch(() => {})
    return () => { mounted = false }
  }, [addEvent])

  // --- Sensor Handlers ---
  const handleDistanceChange = (e) => {
    const val = parseInt(e.target.value, 10)
    setObstacleDistance(val)
    if (val <= 30) {
      addEvent('PROXIMITY', `Critical obstacle alert: Object at ${val} cm (< 30 cm threshold). Haptic vibration triggered.`, 'vlab-timeline-badge-warn')
    }
    if (backendDeviceId) {
      navicaneApi.ingestDeviceEvent(backendDeviceId, {
        v: 1,
        type: 'SENSOR_TELEMETRY',
        seq: seq,
        ts: Math.floor(Date.now() / 1000),
        s: [{ id: 'F', cm: val, q: 'OK', h: 'OK' }],
      }).catch(() => {})
      setSeq((s) => s + 1)
    }
  }

  const handleFallToggle = (isFall) => {
    setFallDetected(isFall)
    if (isFall) {
      addEvent('FALL (IMU)', 'Sudden tilt and acceleration spike detected! Cane impact sequence initiated.', 'vlab-timeline-badge-sos')
    } else {
      addEvent('IMU', 'Fall state cleared. Orientation returned to normal.', 'vlab-timeline-badge-info')
    }
  }

  const handleWaterToggle = (isWater) => {
    setWaterDetected(isWater)
    if (isWater) {
      addEvent('WATER SENSOR', 'Water puddle detected by cane tip ground probes! Surface wet alert sent.', 'vlab-timeline-badge-warn')
    } else {
      addEvent('WATER SENSOR', 'Ground surface dry. Surface moisture normalized.', 'vlab-timeline-badge-info')
    }
  }

  const handleBatteryChange = (e) => {
    const val = parseInt(e.target.value, 10)
    setBatteryLevel(val)
    if (val <= 15) {
      addEvent('BATTERY', `Low battery warning: ${val}% remaining. Power saving mode suggested.`, 'vlab-timeline-badge-warn')
    }
  }

  // --- Device Controls (Events) ---
  const handleTriggerSos = async () => {
    const check = validateCoordinates(simLat, simLon)
    if (!check.valid) {
      setLocError(check.error)
      setPipelineStatus('LOCATION UNAVAILABLE')
      addEvent('VALIDATION ERROR', check.error, 'vlab-timeline-badge-warn')
      return
    }
    setLocError('')
    setSosActive(true)
    setPipelineStatus('SUBMITTING')
    const idempotencyKey = `sim-sos-${Date.now()}`
    addEvent(
      'SOS (SIMULATED)',
      `EMERGENCY SOS TRIGGERED (Simulated)! Device ID: ${backendDeviceIdentifier}. Simulated GPS: ${check.lat}, ${check.lon}. Submitting to FastAPI backend...`,
      'vlab-timeline-badge-sos'
    )

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance('Simulated SOS triggered. Emergency broadcast dispatched.')
      utterance.rate = 1.0
      window.speechSynthesis.speak(utterance)
    }

    try {
      const res = await navicaneApi.createSos({
        device_id: backendDeviceId || null,
        trigger_source: 'virtual_device_lab',
        idempotency_key: idempotencyKey,
        location: {
          latitude: check.lat,
          longitude: check.lon,
          accuracy_meters: locationOrigin === 'browser_geolocation' && capturedMeta ? capturedMeta.accuracy_meters : null,
          captured_at: locationOrigin === 'browser_geolocation' && capturedMeta ? capturedMeta.captured_at : new Date().toISOString(),
          source: locationOrigin === 'browser_geolocation' ? 'simulated_browser_geolocation' : 'simulated_gps',
        },
      })
      const sid = res.session?.id || 'unknown'
      setLastSessionId(sid)
      setPipelineStatus('PERSISTED')
      addEvent(
        'BACKEND PERSISTED',
        `SOS Session created & persisted: ${sid}. State: ${res.session?.emergency_status}, Sharing: ${res.session?.sharing_status}.`,
        'vlab-timeline-badge-success'
      )

      // Query delivery status
      setTimeout(async () => {
        try {
          const deliveries = await navicaneApi.listSessionDeliveries(sid)
          if (deliveries && deliveries.length > 0) {
            const del = deliveries[0]
            setPipelineStatus(del.status === 'SENT' ? 'TELEGRAM SENT' : 'TELEGRAM FAILED')
            addEvent(
              'TELEGRAM DISPATCH',
              `Telegram Delivery: Status is ${del.status} (Channel: ${del.channel}). Caregiver alert dispatched.`,
              del.status === 'SENT' ? 'vlab-timeline-badge-success' : 'vlab-timeline-badge-warn'
            )
          } else {
            setPipelineStatus('BACKEND ACCEPTED')
            addEvent(
              'TELEGRAM',
              'No linked Telegram caregiver found. Link Telegram in Caregivers tab to receive live alerts.',
              'vlab-timeline-badge-info'
            )
          }
        } catch {
          setPipelineStatus('TELEGRAM FAILED')
        }
      }, 1200)
    } catch (err) {
      setPipelineStatus('BACKEND ERROR')
      addEvent(
        'BACKEND ERROR',
        `Failed to persist SOS: ${err.message || 'API error'}`,
        'vlab-timeline-badge-warn'
      )
    }
  }

  const handleSimulateLocationUpdate = async () => {
    if (!lastSessionId) return
    const check = validateCoordinates(simLat, simLon)
    if (!check.valid) {
      setLocError(check.error)
      addEvent('VALIDATION ERROR', check.error, 'vlab-timeline-badge-warn')
      return
    }
    try {
      await navicaneApi.submitSosLocation(lastSessionId, {
        latitude: check.lat,
        longitude: check.lon,
        accuracy_meters: locationOrigin === 'browser_geolocation' && capturedMeta ? capturedMeta.accuracy_meters : null,
        captured_at: new Date().toISOString(),
        source: locationOrigin === 'browser_geolocation' ? 'simulated_browser_geolocation' : 'simulated_gps',
      })
      addEvent(
        '10M UPDATE (SIMULATED)',
        `Submitted fresh simulated GPS (${check.lat}, ${check.lon}) to session ${lastSessionId.slice(0, 8)}….`,
        'vlab-timeline-badge-success'
      )
    } catch (err) {
      addEvent('UPDATE ERROR', err.message || 'Could not submit location update.', 'vlab-timeline-badge-warn')
    }
  }

  const handleStopSessionSharing = async () => {
    if (!lastSessionId) return
    try {
      const res = await navicaneApi.stopSosSharing(lastSessionId)
      setSosActive(false)
      setPipelineStatus('SHARING STOPPED')
      addEvent(
        'SHARING STOPPED',
        `Location sharing STOPPED for session ${lastSessionId.slice(0, 8)}…. Emergency status preserved: ${res.session?.emergency_status}.`,
        'vlab-timeline-badge-info'
      )
    } catch (err) {
      addEvent('STOP ERROR', err.message || 'Could not stop location sharing.', 'vlab-timeline-badge-warn')
    }
  }

  const handleCaptureCurrentLocation = async () => {
    setCaptureState('CAPTURING')
    setCaptureStage('Requesting permission')
    setCaptureError('')
    const res = await acquireBestDeviceLocation({
      windowMs: 10000,
      targetAccuracyMeters: 25,
      onStage: (stg) => setCaptureStage(stg),
    })
    if (res.ok) {
      setSimLat(String(res.location.latitude))
      setSimLon(String(res.location.longitude))
      setLocationOrigin('browser_geolocation')
      setCapturedMeta(res.location)
      setCaptureState('CAPTURED')
      setLocError('')
      addEvent(
        'REAL LOCATION CAPTURED',
        `Captured ${res.location.latitude.toFixed(6)}, ${res.location.longitude.toFixed(6)} (${res.location.quality.label}: ±${res.location.accuracy_meters != null ? Math.round(res.location.accuracy_meters) : '?'}m) via ${res.location.source}.`,
        'vlab-timeline-badge-success'
      )
    } else {
      setCaptureState('ERROR')
      setCaptureError(res.error)
      addEvent('LOCATION CAPTURE FAILED', res.error, 'vlab-timeline-badge-warn')
    }
  }

  const handleTriggerAssistant = () => {
    setAssistantSpeaking(true)
    const statusMsg = `NAVICANE Virtual Assistant: Cane operational. Obstacle distance is ${obstacleDistance} centimeters. ${
      waterDetected ? 'Caution, water detected on path.' : 'Path dry.'
    } ${fallDetected ? 'Warning, fall orientation detected.' : 'Orientation stable.'} Battery at ${batteryLevel} percent.`

    addEvent('ASSISTANT', statusMsg, 'vlab-timeline-badge-info')

    if (backendDeviceId) {
      navicaneApi.ingestDeviceEvent(backendDeviceId, {
        v: 1,
        type: 'DEVICE_STATUS',
        seq: seq,
        ts: Math.floor(Date.now() / 1000),
        state: 'CONNECTED',
      }).catch(() => {})
      setSeq((s) => s + 1)
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(
        `NAVICANE Assistant. Obstacle distance ${obstacleDistance} centimeters. ${waterDetected ? 'Water detected.' : 'Path clear.'} Battery ${batteryLevel} percent.`
      )
      utterance.onend = () => setAssistantSpeaking(false)
      utterance.onerror = () => setAssistantSpeaking(false)
      window.speechSynthesis.speak(utterance)
    } else {
      setTimeout(() => setAssistantSpeaking(false), 2500)
    }
  }

  // --- Full Scenario Simulation ---
  const stopScenario = () => {
    scenarioTimersRef.current.forEach((t) => clearTimeout(t))
    scenarioTimersRef.current = []
    setScenarioRunning(false)
    setScenarioStep(0)
    addEvent('SCENARIO', 'Scenario execution halted by user.', 'vlab-timeline-badge-info')
  }

  const runFullEmergencyScenario = () => {
    if (scenarioRunning) {
      stopScenario()
      return
    }

    setScenarioRunning(true)
    setScenarioStep(1)
    scenarioTimersRef.current.forEach((t) => clearTimeout(t))
    scenarioTimersRef.current = []

    addEvent('SCENARIO', '▶ Starting Full Emergency Scenario demonstration...', 'vlab-timeline-badge-info')

    const steps = [
      {
        delay: 1500,
        step: 2,
        action: () => {
          setObstacleDistance(30)
          addEvent('SCENARIO [1/8]', 'Step 1: Rapid obstacle approach detected! Ultrasonic reading dropped to 30 cm.', 'vlab-timeline-badge-warn')
        },
      },
      {
        delay: 3200,
        step: 3,
        action: () => {
          setFallDetected(true)
          addEvent('SCENARIO [2/8]', 'Step 2: IMU detects sudden impact acceleration (3.1g) and severe cane tilt (> 65°).', 'vlab-timeline-badge-sos')
        },
      },
      {
        delay: 5000,
        step: 4,
        action: () => {
          addEvent('SCENARIO [3/8]', 'Step 3: User unresponsive during 10-second buzzer countdown window.', 'vlab-timeline-badge-warn')
        },
      },
      {
        delay: 6800,
        step: 5,
        action: () => {
          setSosActive(true)
          addEvent('SCENARIO [4/8]', `Step 4: SOS Auto-Dispatched! Simulated GPS: ${simLat}, ${simLon}. Status: ACTIVE.`, 'vlab-timeline-badge-sos')
        },
      },
      {
        delay: 8600,
        step: 6,
        action: () => {
          addEvent('SCENARIO [5/8]', 'Step 5: Caregiver Telegram Bot dispatches urgent push notification with live GPS tracking link.', 'vlab-timeline-badge-success')
        },
      },
      {
        delay: 10400,
        step: 7,
        action: () => {
          setWaterDetected(true)
          addEvent('SCENARIO [6/8]', 'Step 6: Cane tip probes confirm standing water pool at fall site.', 'vlab-timeline-badge-warn')
        },
      },
      {
        delay: 12200,
        step: 8,
        action: () => {
          addEvent('SCENARIO [7/8]', 'Step 7: Caregiver presses "Acknowledge" via Telegram inline button. Location sharing continues safely.', 'vlab-timeline-badge-success')
        },
      },
      {
        delay: 14000,
        step: 9,
        action: () => {
          addEvent('SCENARIO [8/8]', 'Step 8: Full emergency demonstration completed successfully. All fail-safes passed.', 'vlab-timeline-badge-success')
          setScenarioRunning(false)
          setScenarioStep(0)
        },
      },
    ]

    steps.forEach(({ delay, step, action }) => {
      const timerId = setTimeout(() => {
        setScenarioStep(step)
        action()
      }, delay)
      scenarioTimersRef.current.push(timerId)
    })
  }

  // Reset all state to defaults
  const handleReset = () => {
    stopScenario()
    setObstacleDistance(120)
    setFallDetected(false)
    setWaterDetected(false)
    setBatteryLevel(85)
    setSosActive(false)
    setTimeline([
      {
        id: `init-${Date.now()}`,
        time: getCurrentTime(),
        badge: 'SYSTEM',
        badgeClass: 'vlab-timeline-badge-info',
        text: 'Simulation state reset to default. NAV-VIRTUAL-001 connected.',
      },
    ])
  }

  return (
    <>
      {/* 1. Existing Application Header */}
      <AppHeader
        title="Virtual Device Lab"
        showBack={true}
        right={
          <span className="pill pill--warn" style={{ fontSize: 11, fontWeight: 700 }}>
            Simulation Mode
          </span>
        }
      />

      {/* 2. Existing Application Content Area */}
      <div className="screen" style={{ paddingTop: 8, paddingBottom: 88 }}>
        {/* Description */}
        <p className="hint" style={{ marginTop: 0, marginBottom: 14 }}>
          Virtual Device Lab validates software workflows using simulated device events. It does not prove physical ESP32, sensor, electrical, BLE radio or real-world emergency performance.
        </p>

        {/* 3. Virtual ESP32 Device Card */}
        <section className="card vlab-card vlab-esp-card">
          <Esp32Graphic size={100} />
          <div className="vlab-esp-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Wifi size={16} color="var(--success)" strokeWidth={2.6} />
              <div className="vlab-esp-title">Virtual ESP32 Device</div>
            </div>
            <div>
              <span className="vlab-esp-pill">
                <Check size={12} strokeWidth={3} />
                Connected (Simulated)
              </span>
            </div>
            <div className="vlab-esp-device-id">Device ID: NAV-VIRTUAL-001</div>
          </div>
        </section>

        {/* 4. Status 4-Grid Cards */}
        <section className="vlab-status-grid" aria-label="Device Status Overview">
          {/* Battery */}
          <div className="vlab-stat-tile">
            <div className="vlab-stat-icon-wrap">
              {batteryLevel > 20 ? (
                <Battery size={18} color="var(--success)" strokeWidth={2.4} />
              ) : (
                <BatteryCharging size={18} color="var(--danger)" strokeWidth={2.4} />
              )}
            </div>
            <div className="vlab-stat-val">{batteryLevel}%</div>
            <div className="vlab-stat-label">Battery</div>
          </div>

          {/* Uptime */}
          <div className="vlab-stat-tile">
            <div className="vlab-stat-icon-wrap">
              <Activity size={18} color="#7C3AED" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm">{formatUptime(uptimeSeconds)}</div>
            <div className="vlab-stat-label">Uptime</div>
          </div>

          {/* Mode */}
          <div className="vlab-stat-tile">
            <div className="vlab-stat-icon-wrap">
              <Layers size={18} color="var(--primary)" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm" style={{ fontWeight: 700 }}>Simulation</div>
            <div className="vlab-stat-label">Mode</div>
          </div>

          {/* GPS (Sim) */}
          <div className="vlab-stat-tile">
            <div className="vlab-stat-icon-wrap">
              <MapPin size={18} color="#EA580C" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm" style={{ fontSize: '8.5px', lineHeight: 1.2 }}>
              {simLat || '—'}<br />{simLon || '—'}
            </div>
            <div className="vlab-stat-label">SIMULATED GPS</div>
          </div>
        </section>

        {/* 5. Sensor Simulation Card */}
        <section className="card vlab-card">
          <div className="vlab-card-header">
            <Settings size={18} color="#EA580C" strokeWidth={2.4} />
            <div>
              <h3 className="vlab-card-title">Sensor Simulation</h3>
              <p className="vlab-card-subtitle">Adjust sensor values or trigger events manually.</p>
            </div>
          </div>

          {/* Simulated GPS Coordinates + Real Location Injection */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <MapPin size={15} color="#EA580C" strokeWidth={2.4} />
                <span>
                  {locationOrigin === 'browser_geolocation'
                    ? 'REAL DEVICE LOCATION CAPTURED (SIMULATED TEST)'
                    : 'Simulated GPS (MANUAL SIMULATION)'}
                </span>
              </div>
              <div className="vlab-value-box">{pipelineStatus}</div>
            </div>

            {/* Real Location Injection Box */}
            <div
              style={{
                marginTop: 8,
                padding: '10px 12px',
                borderRadius: 10,
                border: '1px solid var(--border, rgba(255,255,255,0.12))',
                background: 'rgba(59, 130, 246, 0.06)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>REAL LOCATION INJECTION</div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Capture your current device location and inject it into this simulated emergency test.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 12.5 }}
                  disabled={captureState === 'CAPTURING'}
                  onClick={handleCaptureCurrentLocation}
                >
                  <MapPin size={14} />{' '}
                  {captureState === 'CAPTURING'
                    ? captureStage || 'Acquiring…'
                    : captureState === 'CAPTURED' || captureState === 'ERROR'
                    ? 'Retry Current Location'
                    : 'USE MY CURRENT LOCATION'}
                </button>
              </div>

              {captureState === 'CAPTURED' && capturedMeta && (
                <div style={{ marginTop: 8, fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <span><strong>Status:</strong> CAPTURED</span>
                  <span>
                    <strong>Accuracy:</strong>{' '}
                    {capturedMeta.accuracy_meters != null
                      ? `±${Math.round(capturedMeta.accuracy_meters)} m (${capturedMeta.quality?.label})`
                      : 'Unavailable'}
                  </span>
                  <span><strong>Source:</strong> {capturedMeta.source}</span>
                  <span><strong>Time:</strong> {new Date(capturedMeta.captured_at).toLocaleTimeString()}</span>
                </div>
              )}

              {captureState === 'ERROR' && captureError && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#DC2626', fontWeight: 600 }}>
                  {captureError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                value={simLat}
                onChange={(e) => { setSimLat(e.target.value); setLocError(''); setLocationOrigin('manual_simulation') }}
                placeholder="Latitude (-90 to 90)"
                aria-label="Simulated Latitude"
                className="input"
                style={{ flex: 1, padding: '6px 10px', fontSize: 13 }}
              />
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                value={simLon}
                onChange={(e) => { setSimLon(e.target.value); setLocError(''); setLocationOrigin('manual_simulation') }}
                placeholder="Longitude (-180 to 180)"
                aria-label="Simulated Longitude"
                className="input"
                style={{ flex: 1, padding: '6px 10px', fontSize: 13 }}
              />
            </div>
            {locError ? (
              <div style={{ color: '#DC2626', fontSize: 12, marginTop: 4 }}>{locError}</div>
            ) : (
              <div style={{ marginTop: 8 }}>
                <NavicaneMap
                  locations={
                    validateCoordinates(simLat, simLon).valid
                      ? [
                          {
                            id: 'vlab-sim-preview',
                            latitude: Number(simLat),
                            longitude: Number(simLon),
                            accuracy_meters: locationOrigin === 'browser_geolocation' && capturedMeta ? capturedMeta.accuracy_meters : null,
                            source: locationOrigin === 'browser_geolocation' ? 'simulated_browser_geolocation' : 'simulated_gps',
                            freshness: 'FRESH',
                            captured_at: locationOrigin === 'browser_geolocation' && capturedMeta ? capturedMeta.captured_at : new Date().toISOString(),
                          },
                        ]
                      : []
                  }
                  mode="virtual_lab"
                  height={200}
                  showTrail={false}
                />
              </div>
            )}
          </div>

          {/* Obstacle Distance */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Radio size={15} color="#EA580C" strokeWidth={2.4} />
                <span>Obstacle Distance (Ultrasonic)</span>
              </div>
              <div className="vlab-value-box">{obstacleDistance} cm</div>
            </div>
            <input
              type="range"
              min="10"
              max="400"
              value={obstacleDistance}
              onChange={handleDistanceChange}
              className="vlab-slider"
              aria-label="Obstacle Distance slider"
            />
          </div>

          {/* Fall Detection */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Footprints size={15} color="#EA580C" strokeWidth={2.4} />
                <span>Fall Detection (IMU)</span>
              </div>
              <div className="vlab-toggle-group">
                <button
                  type="button"
                  className={`vlab-toggle-btn ${!fallDetected ? 'active' : ''}`}
                  onClick={() => handleFallToggle(false)}
                >
                  {!fallDetected && <Check size={12} strokeWidth={2.6} />}
                  Normal
                </button>
                <button
                  type="button"
                  className={`vlab-toggle-btn ${fallDetected ? 'active' : ''}`}
                  onClick={() => handleFallToggle(true)}
                >
                  {fallDetected && <Check size={12} strokeWidth={2.6} />}
                  Fall
                </button>
              </div>
            </div>
          </div>

          {/* Water Detection */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Droplet size={15} color="#EA580C" strokeWidth={2.4} />
                <span>Water Detection</span>
              </div>
              <div className="vlab-toggle-group">
                <button
                  type="button"
                  className={`vlab-toggle-btn ${!waterDetected ? 'active' : ''}`}
                  onClick={() => handleWaterToggle(false)}
                >
                  {!waterDetected && <Check size={12} strokeWidth={2.6} />}
                  Dry
                </button>
                <button
                  type="button"
                  className={`vlab-toggle-btn ${waterDetected ? 'active' : ''}`}
                  onClick={() => handleWaterToggle(true)}
                >
                  {waterDetected && <Check size={12} strokeWidth={2.6} />}
                  Water
                </button>
              </div>
            </div>
          </div>

          {/* Battery Level */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Battery size={15} color="#EA580C" strokeWidth={2.4} />
                <span>Battery Level</span>
              </div>
              <div className="vlab-value-box">{batteryLevel} %</div>
            </div>
            <input
              type="range"
              min="5"
              max="100"
              value={batteryLevel}
              onChange={handleBatteryChange}
              className="vlab-slider"
              aria-label="Battery Level slider"
            />
          </div>
        </section>

        {/* 6. Device Controls (Events) Card */}
        <section className="card vlab-card">
          <div className="vlab-card-header">
            <AlertTriangle size={18} color="#EA580C" strokeWidth={2.4} />
            <div>
              <h3 className="vlab-card-title">Device Controls (Events)</h3>
              <p className="vlab-card-subtitle">Trigger NAVICANE device actions.</p>
            </div>
          </div>

          <div className="vlab-event-btns">
            {/* Trigger SOS (Simulated) */}
            <button
              type="button"
              className="vlab-sos-btn"
              onClick={handleTriggerSos}
              aria-label="Trigger SOS (Simulated)"
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2v4" />
                  <path d="m4.93 4.93 2.83 2.83" />
                  <path d="M2 12h4" />
                  <path d="m4.93 19.07 2.83-2.83" />
                  <path d="M12 22v-4" />
                  <path d="m19.07 19.07-2.83-2.83" />
                  <path d="M22 12h-4" />
                  <path d="m19.07 4.93-2.83 2.83" />
                  <circle cx="12" cy="12" r="3" fill="#FFFFFF" fillOpacity="0.3" />
                </svg>
              </div>
              <div>
                <div className="vlab-sos-btn-title">Trigger SOS</div>
                <div className="vlab-sos-btn-sub">(Simulated)</div>
              </div>
            </button>

            {/* Trigger Assistant (Simulated) */}
            <button
              type="button"
              className="vlab-assistant-btn"
              onClick={handleTriggerAssistant}
              aria-label="Trigger Assistant (Simulated)"
            >
              <Headphones size={20} color="#EA580C" strokeWidth={2.3} />
              <div>
                <div className="vlab-assistant-btn-title">Trigger Assistant</div>
                <div className="vlab-assistant-btn-sub">
                  {assistantSpeaking ? 'Speaking...' : '(Simulated)'}
                </div>
              </div>
            </button>
          </div>

          {lastSessionId && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 38, fontSize: 12.5 }}
                onClick={handleSimulateLocationUpdate}
              >
                <MapPin size={14} /> Send 10m GPS Update
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1, minHeight: 38, fontSize: 12.5 }}
                onClick={handleStopSessionSharing}
              >
                <Square size={14} /> Stop Sharing
              </button>
            </div>
          )}
        </section>

        {/* 7. Scenario Simulation Card */}
        <section className="card vlab-card">
          <div className="vlab-card-header">
            <Clapperboard size={18} color="#7C3AED" strokeWidth={2.4} />
            <div>
              <h3 className="vlab-card-title">Scenario Simulation</h3>
              <p className="vlab-card-subtitle">Run a complete, realistic demonstration flow.</p>
            </div>
          </div>

          <button
            type="button"
            className="vlab-scenario-btn"
            onClick={runFullEmergencyScenario}
            style={{
              backgroundColor: scenarioRunning ? 'var(--danger-soft)' : undefined,
              color: scenarioRunning ? 'var(--danger)' : undefined,
              borderColor: scenarioRunning ? 'var(--danger)' : undefined,
            }}
          >
            {scenarioRunning ? (
              <>
                <Square size={15} fill="currentColor" />
                <span>Stop Scenario (Step {scenarioStep}/8)</span>
              </>
            ) : (
              <>
                <Play size={15} fill="currentColor" />
                <span>Run Full Emergency Scenario</span>
              </>
            )}
          </button>
        </section>

        {/* 8. Live Event Timeline & Telegram Status Card */}
        <section className="card vlab-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={16} color="#EA580C" strokeWidth={2.4} />
              <h3 style={{ fontSize: '13.5px', fontWeight: 700, margin: 0, color: 'var(--text)' }}>
                Live Event Timeline
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={handleReset}
                title="Reset simulation state to defaults"
                className="btn btn-ghost"
                style={{ padding: '3px 8px', fontSize: '11px', minHeight: 28 }}
              >
                <RotateCcw size={11} /> Reset
              </button>
              <button
                type="button"
                onClick={() => setTimeline([])}
                title="Clear timeline log"
                className="btn btn-ghost"
                style={{ padding: '3px 8px', fontSize: '11px', minHeight: 28 }}
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>

          {/* Telegram Status Note */}
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '8px 10px',
              marginBottom: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
              fontSize: '11px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text)' }}>
              <span className="dotmark ok" />
              <span><strong>Telegram Bot:</strong> Simulation / Mock Delivery Active</span>
            </div>
            <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>Zero Cost Mode</span>
          </div>

          {/* Timeline Items */}
          <div className="vlab-timeline-wrap">
            {timeline.length === 0 ? (
              <div style={{ padding: '14px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
                No events recorded. Adjust sensors or trigger an event above.
              </div>
            ) : (
              timeline.map((ev) => (
                <div key={ev.id} className="vlab-timeline-item">
                  <span className="vlab-timeline-time">{ev.time}</span>
                  <span className={`vlab-timeline-badge ${ev.badgeClass}`}>{ev.badge}</span>
                  <span className="vlab-timeline-text">{ev.text}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* 9. Existing Application Bottom Navigation */}
      <TabBar active="lab" />
    </>
  )
}
