import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  Menu,
  Bell,
  User,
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
  Home,
  ShieldAlert,
  MoreHorizontal,
  Check,
  RotateCcw,
  Volume2,
  Trash2,
} from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import Esp32Graphic from './Esp32Graphic.jsx'
import './virtual-lab.css'

export default function VirtualDeviceLab() {
  const { navigate } = useRouter()

  // --- Sensor States ---
  const [obstacleDistance, setObstacleDistance] = useState(120)
  const [fallDetected, setFallDetected] = useState(false)
  const [waterDetected, setWaterDetected] = useState(false)
  const [batteryLevel, setBatteryLevel] = useState(85)

  // --- System Uptime State (Live ticking) ---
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
      ...prev.slice(0, 49), // retain up to 50 events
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

  // --- Sensor Handlers ---
  const handleDistanceChange = (e) => {
    const val = parseInt(e.target.value, 10)
    setObstacleDistance(val)
    if (val <= 30) {
      addEvent('PROXIMITY', `Critical obstacle alert: Object at ${val} cm (< 30 cm threshold). Haptic vibration triggered.`, 'vlab-timeline-badge-warn')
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
  const handleTriggerSos = () => {
    setSosActive(true)
    addEvent(
      'SOS (SIMULATED)',
      'EMERGENCY SOS TRIGGERED (Simulated)! Device ID: NAV-VIRTUAL-001. Fixed GPS coordinates: 12.9716° N, 77.5946° E. Caregiver alert broadcast dispatched.',
      'vlab-timeline-badge-sos'
    )

    // Voice announcement if speech synthesis is available
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance('Simulated SOS triggered. Emergency broadcast dispatched.')
      utterance.rate = 1.0
      window.speechSynthesis.speak(utterance)
    }

    setTimeout(() => {
      addEvent(
        'TELEGRAM (MOCK)',
        'Telegram Caregiver Alert delivered: "🚨 NAVICANE SOS Alert from NAV-VIRTUAL-001 at (12.9716, 77.5946). Battery: ' + batteryLevel + '%."',
        'vlab-timeline-badge-success'
      )
    }, 1200)
  }

  const handleTriggerAssistant = () => {
    setAssistantSpeaking(true)
    const statusMsg = `NAVICANE Virtual Assistant: Cane operational. Obstacle distance is ${obstacleDistance} centimeters. ${
      waterDetected ? 'Caution, water detected on path.' : 'Path dry.'
    } ${fallDetected ? 'Warning, fall orientation detected.' : 'Orientation stable.'} Battery at ${batteryLevel} percent.`

    addEvent('ASSISTANT', statusMsg, 'vlab-timeline-badge-info')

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
          addEvent('SCENARIO [4/8]', 'Step 4: SOS Auto-Dispatched! Coordinates locked: 12.9716° N, 77.5946° E. Status: ACTIVE.', 'vlab-timeline-badge-sos')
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
    <div className="vlab-shell">
      {/* 1. Top Application Bar */}
      <header className="vlab-topbar">
        <div className="vlab-topbar-left">
          <button
            type="button"
            className="vlab-icon-btn"
            aria-label="Open navigation menu"
            onClick={() => navigate('/dashboard')}
          >
            <Menu size={22} />
          </button>
          <div className="vlab-topbar-brand" onClick={() => navigate('/dashboard')}>
            {/* Walking silhouette logo */}
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FF6B00" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="13" cy="4" r="2" />
              <path d="m9 20 3-6 3 1 2 5" />
              <path d="m6 17 3-3 2-6-3-2-3 4" />
              <path d="M17 14l2 6" stroke="#C2410C" strokeWidth="2.5" />
            </svg>
            <div>
              <div className="vlab-brand-title">NAVICANE</div>
              <div className="vlab-brand-subtitle">Assistive Navigation System</div>
            </div>
          </div>
        </div>

        <div className="vlab-topbar-right">
          <div className="vlab-bell-wrapper">
            <button
              type="button"
              className="vlab-icon-btn"
              aria-label="Notifications"
              onClick={() => navigate('/alerts')}
            >
              <Bell size={20} />
            </button>
            <span className="vlab-bell-dot" />
          </div>
          <button
            type="button"
            className="vlab-avatar-btn"
            aria-label="User profile"
            onClick={() => navigate('/profile')}
          >
            <User size={18} />
          </button>
        </div>
      </header>

      {/* 2. Main Page Content */}
      <main className="vlab-container">
        {/* Page Title & Simulation Mode Badge */}
        <section className="vlab-page-header">
          <div className="vlab-page-title-row">
            <div className="vlab-page-title-left">
              <FlaskConical size={24} color="#EA580C" strokeWidth={2.4} />
              <h1 className="vlab-page-title">Virtual Device Lab</h1>
            </div>
            <span className="vlab-sim-badge">Simulation Mode</span>
          </div>
          <p className="vlab-page-subtitle">Simulate the NAVICANE device, sensors and emergency events.</p>
        </section>

        {/* 3. Virtual ESP32 Device Card */}
        <section className="vlab-card vlab-esp-card">
          <Esp32Graphic size={110} />
          <div className="vlab-esp-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <Wifi size={17} color="#16A34A" strokeWidth={2.6} />
              <div className="vlab-esp-title" style={{ margin: 0 }}>Virtual ESP32 Device</div>
            </div>
            <div>
              <span className="vlab-esp-connected-pill">
                <Check size={12} strokeWidth={3} />
                Connected (Simulated)
              </span>
            </div>
            <div className="vlab-esp-device-id">Device ID: NAV-VIRTUAL-001</div>
          </div>
        </section>

        {/* 4. Status 4-Grid Cards */}
        <section className="vlab-status-grid" aria-label="Device Status Overview">
          {/* Card 1: Battery */}
          <div className="vlab-stat-card">
            <div className="vlab-stat-icon-wrap">
              {batteryLevel > 20 ? (
                <Battery size={20} color="#16A34A" strokeWidth={2.4} />
              ) : (
                <BatteryCharging size={20} color="#DC2626" strokeWidth={2.4} />
              )}
            </div>
            <div className="vlab-stat-val">{batteryLevel}%</div>
            <div className="vlab-stat-label">Battery</div>
          </div>

          {/* Card 2: Uptime */}
          <div className="vlab-stat-card">
            <div className="vlab-stat-icon-wrap">
              <Activity size={20} color="#7C3AED" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm">{formatUptime(uptimeSeconds)}</div>
            <div className="vlab-stat-label">Uptime</div>
          </div>

          {/* Card 3: Mode */}
          <div className="vlab-stat-card">
            <div className="vlab-stat-icon-wrap">
              <Layers size={20} color="#6366F1" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm" style={{ fontWeight: 700 }}>Simulation</div>
            <div className="vlab-stat-label">Mode</div>
          </div>

          {/* Card 4: GPS */}
          <div className="vlab-stat-card">
            <div className="vlab-stat-icon-wrap">
              <MapPin size={20} color="#EA580C" strokeWidth={2.4} />
            </div>
            <div className="vlab-stat-val-sm" style={{ fontSize: '9px', lineHeight: 1.2 }}>
              12.9716° N<br />77.5946° E
            </div>
            <div className="vlab-stat-label">GPS (Sim)</div>
          </div>
        </section>

        {/* 5. Sensor Simulation Card */}
        <section className="vlab-card">
          <div className="vlab-card-header">
            <Settings size={20} color="#EA580C" strokeWidth={2.4} />
            <div>
              <h2 className="vlab-card-title">Sensor Simulation</h2>
              <p className="vlab-card-subtitle">Adjust sensor values or trigger events manually.</p>
            </div>
          </div>

          {/* Row 1: Obstacle Distance (Ultrasonic) */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Radio size={16} color="#EA580C" strokeWidth={2.4} />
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

          {/* Row 2: Fall Detection (IMU) */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Footprints size={16} color="#EA580C" strokeWidth={2.4} />
                <span>Fall Detection (IMU)</span>
              </div>
              <div className="vlab-toggle-group">
                <button
                  type="button"
                  className={`vlab-toggle-btn ${!fallDetected ? 'active' : ''}`}
                  onClick={() => handleFallToggle(false)}
                >
                  {!fallDetected && <Check size={13} strokeWidth={2.6} />}
                  Normal
                </button>
                <button
                  type="button"
                  className={`vlab-toggle-btn ${fallDetected ? 'active' : ''}`}
                  onClick={() => handleFallToggle(true)}
                >
                  {fallDetected && <Check size={13} strokeWidth={2.6} />}
                  Fall
                </button>
              </div>
            </div>
          </div>

          {/* Row 3: Water Detection */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Droplet size={16} color="#EA580C" strokeWidth={2.4} />
                <span>Water Detection</span>
              </div>
              <div className="vlab-toggle-group">
                <button
                  type="button"
                  className={`vlab-toggle-btn ${!waterDetected ? 'active' : ''}`}
                  onClick={() => handleWaterToggle(false)}
                >
                  {!waterDetected && <Check size={13} strokeWidth={2.6} />}
                  Dry
                </button>
                <button
                  type="button"
                  className={`vlab-toggle-btn ${waterDetected ? 'active' : ''}`}
                  onClick={() => handleWaterToggle(true)}
                >
                  {waterDetected && <Check size={13} strokeWidth={2.6} />}
                  Water
                </button>
              </div>
            </div>
          </div>

          {/* Row 4: Battery Level */}
          <div className="vlab-sensor-row">
            <div className="vlab-sensor-row-header">
              <div className="vlab-sensor-label-group">
                <Battery size={16} color="#EA580C" strokeWidth={2.4} />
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
        <section className="vlab-card">
          <div className="vlab-card-header">
            <AlertTriangle size={20} color="#EA580C" strokeWidth={2.4} />
            <div>
              <h2 className="vlab-card-title">Device Controls (Events)</h2>
              <p className="vlab-card-subtitle">Trigger NAVICANE device actions.</p>
            </div>
          </div>

          <div className="vlab-event-btns">
            {/* Button 1: Trigger SOS (Simulated) */}
            <button
              type="button"
              className="vlab-sos-btn"
              onClick={handleTriggerSos}
              aria-label="Trigger SOS (Simulated)"
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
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

            {/* Button 2: Trigger Assistant (Simulated) */}
            <button
              type="button"
              className="vlab-assistant-btn"
              onClick={handleTriggerAssistant}
              aria-label="Trigger Assistant (Simulated)"
            >
              <Headphones size={22} color="#EA580C" strokeWidth={2.3} />
              <div>
                <div className="vlab-assistant-btn-title">Trigger Assistant</div>
                <div className="vlab-assistant-btn-sub">
                  {assistantSpeaking ? 'Speaking...' : '(Simulated)'}
                </div>
              </div>
            </button>
          </div>
        </section>

        {/* 7. Scenario Simulation Card */}
        <section className="vlab-card">
          <div className="vlab-card-header">
            <Clapperboard size={20} color="#7C3AED" strokeWidth={2.4} />
            <div>
              <h2 className="vlab-card-title">Scenario Simulation</h2>
              <p className="vlab-card-subtitle">Run a complete, realistic demonstration flow.</p>
            </div>
          </div>

          <button
            type="button"
            className="vlab-scenario-btn"
            onClick={runFullEmergencyScenario}
            style={{
              backgroundColor: scenarioRunning ? '#FEE2E2' : '#F3E8FF',
              color: scenarioRunning ? '#DC2626' : '#6D28D9',
              borderColor: scenarioRunning ? '#FECACA' : '#E9D5FF',
            }}
          >
            {scenarioRunning ? (
              <>
                <Square size={16} fill="currentColor" />
                <span>Stop Scenario (Step {scenarioStep}/8)</span>
              </>
            ) : (
              <>
                <Play size={16} fill="currentColor" />
                <span>Run Full Emergency Scenario</span>
              </>
            )}
          </button>
        </section>

        {/* 8. Live Event Timeline & Telegram Status */}
        <section className="vlab-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={18} color="#EA580C" strokeWidth={2.4} />
              <h3 style={{ fontSize: '14px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                Live Event Timeline
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={handleReset}
                title="Reset simulation state to defaults"
                style={{
                  background: 'none',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  color: '#64748B',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <RotateCcw size={11} /> Reset
              </button>
              <button
                type="button"
                onClick={() => setTimeline([])}
                title="Clear timeline log"
                style={{
                  background: 'none',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  color: '#64748B',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>

          {/* Telegram Status Note */}
          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              padding: '8px 10px',
              marginBottom: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#334155' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#16A34A' }} />
              <span><strong>Telegram Bot:</strong> Simulation / Mock Delivery Active</span>
            </div>
            <span style={{ color: '#64748B' }}>Zero Cost Mode</span>
          </div>

          {/* Timeline Items */}
          <div className="vlab-timeline-wrap">
            {timeline.length === 0 ? (
              <div style={{ padding: '16px 0', textAlign: 'center', color: '#94A3B8', fontSize: '12px' }}>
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
      </main>

      {/* 9. Fixed Bottom Navigation Bar */}
      <nav className="vlab-bottom-nav" aria-label="Bottom Navigation">
        <button
          type="button"
          className="vlab-nav-item"
          onClick={() => navigate('/dashboard')}
        >
          <Home size={20} strokeWidth={2} />
          <span>Dashboard</span>
        </button>

        <button
          type="button"
          className="vlab-nav-item"
          onClick={() => navigate('/locations')}
        >
          <MapPin size={20} strokeWidth={2} />
          <span>Tracking</span>
        </button>

        <button
          type="button"
          className="vlab-nav-item"
          onClick={() => navigate('/sos/live')}
        >
          <ShieldAlert size={20} strokeWidth={2} />
          <span>Emergency</span>
        </button>

        <button
          type="button"
          className="vlab-nav-item active"
          aria-current="page"
          onClick={() => navigate('/virtual-device-lab')}
        >
          <FlaskConical size={20} strokeWidth={2.4} color="#EA580C" />
          <span>Virtual Lab</span>
        </button>

        <button
          type="button"
          className="vlab-nav-item"
          onClick={() => navigate('/settings')}
        >
          <MoreHorizontal size={20} strokeWidth={2} />
          <span>More</span>
        </button>
      </nav>
    </div>
  )
}
