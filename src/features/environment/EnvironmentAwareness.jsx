import { useState } from 'react'
import { ArrowLeft, Compass, ShieldAlert, Radio, Activity } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { TabBar } from '../../components/ui/ui.jsx'
import { ENVIRONMENT_SCENARIOS } from '../../devices/ble/mockEnvironment.js'

export default function EnvironmentAwareness() {
  const { back } = useRouter()
  const [simEnabled, setSimEnabled] = useState(false)
  const [scenarioIdx, setScenarioIdx] = useState(0)
  const [events, setEvents] = useState([])

  const active = simEnabled ? ENVIRONMENT_SCENARIOS[scenarioIdx] : null

  const selectScenario = (idx) => {
    setScenarioIdx(idx)
    setSimEnabled(true)
    const sc = ENVIRONMENT_SCENARIOS[idx]
    if (sc.event && sc.event.type !== 'NONE') {
      setEvents((prev) => [
        { id: Date.now() + Math.random(), at: new Date().toLocaleTimeString(), ...sc.event },
        ...prev,
      ].slice(0, 10))
    }
  }

  return (
    <>
      <div className="screen" style={{ paddingBottom: 88, background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh', fontFamily: 'inherit' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={back}
              aria-label="Back"
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 8, color: 'var(--text)', cursor: 'pointer', display: 'inline-flex' }}
            >
              <ArrowLeft size={18} />
            </button>
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Environment Awareness</h1>
          </div>
          <Compass size={18} color="var(--lime)" />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {simEnabled && (
            <div className="card" style={{ borderColor: 'var(--lime)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Radio size={16} color="var(--lime)" />
              <span><strong>SIMULATED ENVIRONMENT</strong> — Scenario: {active.label}</span>
            </div>
          )}

          {/* Decision Engine Panel */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>Environment Decision</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: active?.state === 'SENSOR_DEGRADED' ? '#f87171' : 'var(--lime)' }}>
                {active ? active.state : 'ENVIRONMENT_UNKNOWN'}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
              Decision Quality: {active ? `${active.qualityScore}%` : '--'} • {simEnabled ? 'Simulation Active' : 'Awaiting ESP32 BLE'}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => selectScenario(simEnabled ? (scenarioIdx + 1) % ENVIRONMENT_SCENARIOS.length : 0)}
                style={{ flex: 1 }}
              >
                {simEnabled ? 'Next Scenario' : 'Start Simulation'}
              </button>
              {simEnabled && (
                <button type="button" className="btn btn-secondary" onClick={() => setSimEnabled(false)}>
                  Stop Sim
                </button>
              )}
            </div>
          </div>

          {/* Directional Awareness Panel (FRONT, LEFT, RIGHT) */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Directional Awareness</div>
            <div className="status-grid">
              {['front', 'left', 'right'].map((key) => {
                const d = active?.[key]
                const shortState = d?.state === 'NO_OBSTACLE_DETECTED' ? 'CLEAR'
                  : (d?.state === 'OBSTACLE_DETECTED' ? 'OBSTACLE' : (d?.state || 'UNKNOWN'))
                return (
                  <div key={key} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, flexWrap: 'wrap', fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
                      <span>{key.toUpperCase()}</span>
                      <span style={{ color: d?.state === 'OBSTACLE_DETECTED' ? '#fbbf24' : (d?.state === 'DEGRADED' ? '#f87171' : 'var(--lime)') }}>
                        {shortState}
                      </span>
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4, color: 'var(--text)' }}>
                      {d && d.distanceCm !== null ? `${d.distanceCm} cm` : '--'}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Zone: {d?.zone || 'UNKNOWN'} • Q: {d?.quality || '--'}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Wall Awareness Panel */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Wall Awareness</div>
            <div className="status-grid">
              {[{ label: 'LEFT WALL', data: active?.leftWall }, { label: 'RIGHT WALL', data: active?.rightWall }].map((w) => (
                <div key={w.label} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, minWidth: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>{w.label}</div>
                  <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4, color: w.data?.state === 'END_CONFIRMED' ? '#fbbf24' : 'var(--text)' }}>
                    {w.data ? w.data.state : 'UNKNOWN'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Dist: {w.data?.distanceCm !== null && w.data?.distanceCm !== undefined ? `${w.data.distanceCm} cm` : '--'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Experimental Ground Observation */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>Downward Ground Observation</span>
              <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 6, background: 'rgba(251,191,36,0.18)', color: '#fbbf24' }}>
                EXPERIMENTAL
              </span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              State: <strong>{active?.ground?.state || 'UNAVAILABLE'}</strong> • Distance: {active?.ground?.distanceCm !== null && active?.ground?.distanceCm !== undefined ? `${active.ground.distanceCm} cm` : '--'}
            </div>
          </div>

          {/* Environment Event History */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={16} color="var(--lime)" />
              <span>Environment Event History</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', maxHeight: 100, overflowY: 'auto' }}>
              {events.length === 0 ? 'No environment events recorded yet.' : events.map((ev) => (
                <div key={ev.id}>{ev.at} — [{ev.source}] {ev.type}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <TabBar active="home" />
    </>
  )
}
