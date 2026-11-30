import { useState } from 'react'
import { ArrowLeft, Bell, Volume2, Vibrate, Lightbulb, Radio, Activity, Sliders, ChevronRight } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { TabBar } from '../../components/ui/ui.jsx'

const ALERT_SCENARIOS = [
  { id: 'normal', label: 'Normal (No Active Alert)', desc: 'All monitored channels within normal bounds.', category: 'NORMAL', priority: 6, source: 'ENVIRONMENT_ENGINE', lifecycle: 'IDLE', ack: 'N/A', bz: 'OFF', vib: 'OFF', led: 'READY' },
  { id: 'info', label: 'Wall-End Information', desc: 'Confirmed lateral wall ending; reassessing surroundings.', category: 'INFORMATION', priority: 5, source: 'WALL_TRACKER', lifecycle: 'ACTIVE', ack: 'UNACKNOWLEDGED', bz: 'CHIRP', vib: 'DOUBLE_TAP', led: 'INFO_BLINK' },
  { id: 'caution', label: 'Sensor Degraded Caution', desc: 'Front sensor experienced consecutive timeouts.', category: 'SENSOR_DEGRADED', priority: 4, source: 'FRONT', lifecycle: 'ACTIVE', ack: 'UNACKNOWLEDGED', bz: 'SLOW_CHIRP', vib: 'PULSE_50MS', led: 'AMBER_BLINK' },
  { id: 'warning', label: 'Front Obstacle Warning', desc: 'Obstacle detected in near/mid-range zone.', category: 'WARNING', priority: 3, source: 'FRONT', lifecycle: 'ACTIVE', ack: 'UNACKNOWLEDGED', bz: 'INTERMITTENT', vib: 'PULSE_200MS', led: 'WARN_BLINK' },
  { id: 'critical', label: 'Immediate Obstacle Critical', desc: 'Obstacle within immediate hazard zone (<=0.55m).', category: 'CRITICAL', priority: 2, source: 'FRONT', lifecycle: 'ACTIVE', ack: 'UNACKNOWLEDGED', bz: 'FAST_BEEP', vib: 'SOLID_100%', led: 'RED_FAST' },
  { id: 'emergency', label: 'Physical SOS Emergency', desc: 'Physical SOS button held >=1.5s. Highest priority.', category: 'EMERGENCY', priority: 1, source: 'PHYSICAL_SOS_BUTTON', lifecycle: 'ACTIVE', ack: 'PENDING_MOBILE', bz: 'SIREN', vib: 'RAPID_BURST', led: 'SOS_FLASH' },
]

function priorityColor(prio) {
  if (prio <= 2) return '#f87171'
  if (prio === 3) return '#fbbf24'
  if (prio === 4) return '#60a5fa'
  return 'var(--lime)'
}

export default function AlertCenter() {
  const { back, navigate } = useRouter()
  const [simEnabled, setSimEnabled] = useState(false)
  const [idx, setIdx] = useState(0)
  const [history, setHistory] = useState([])
  const [infoPref, setInfoPref] = useState('enabled')
  const [verbosity, setVerbosity] = useState('standard')

  const active = simEnabled ? ALERT_SCENARIOS[idx] : null
  const nowStr = new Date().toLocaleTimeString()

  const cycleScenario = () => {
    const next = simEnabled ? (idx + 1) % ALERT_SCENARIOS.length : 0
    setIdx(next)
    setSimEnabled(true)
    const sc = ALERT_SCENARIOS[next]
    setHistory((prev) => [
      { id: Date.now() + Math.random(), at: new Date().toLocaleTimeString(), ...sc },
      ...prev,
    ].slice(0, 10))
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
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Feedback & Alerts</h1>
          </div>
          <Bell size={18} color="var(--lime)" />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {simEnabled && (
            <div className="card" style={{ borderColor: 'var(--lime)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Radio size={16} color="var(--lime)" />
              <span><strong>SIMULATED ALERTS</strong> — {active.label} (not physical hardware output).</span>
            </div>
          )}

          {/* Active Alert Card */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>{active ? active.label : 'No Active Alert'}</span>
              <span style={{ fontSize: 11, fontWeight: 800, color: active ? priorityColor(active.priority) : 'var(--muted)' }}>
                {active ? `P${active.priority} • ${active.category}` : 'IDLE'}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
              {active ? active.desc : 'Connect ESP32 or start simulation to inspect live alert arbitration.'}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.5 }}>
              Source: <strong>{active ? active.source : '--'}</strong> • Lifecycle: <strong>{active ? active.lifecycle : 'IDLE'}</strong><br />
              Ack: <strong>{active ? active.ack : '--'}</strong> • Updated: {active ? nowStr : '--'}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-primary" onClick={cycleScenario} style={{ flex: 1, whiteSpace: 'nowrap' }}>
                {simEnabled ? 'Next Scenario' : 'Simulate Alerts'}
              </button>
              {simEnabled && (
                <button type="button" className="btn btn-secondary" onClick={() => setSimEnabled(false)} style={{ whiteSpace: 'nowrap' }}>
                  Stop Sim
                </button>
              )}
            </div>
          </div>

          {/* Multimodal Feedback Status */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Multimodal Feedback Status</div>
            <div className="status-grid">
              {[
                { label: 'BUZZER', icon: <Volume2 size={14} />, cmd: active ? active.bz : 'UNKNOWN' },
                { label: 'VIBRATION', icon: <Vibrate size={14} />, cmd: active ? active.vib : 'UNKNOWN' },
                { label: 'STATUS LED', icon: <Lightbulb size={14} />, cmd: active ? active.led : 'UNKNOWN' },
              ].map((act) => (
                <div key={act.label} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
                    {act.icon} {act.label}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>{act.cmd}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 4 }}>
                    Avail: UNKNOWN • Out: {simEnabled ? 'NOT CONFIRMED (SIM)' : 'UNKNOWN'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Button Diagnostics Link */}
          <button
            type="button"
            className="card"
            onClick={() => navigate('/sensors')}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', textAlign: 'left', cursor: 'pointer', color: 'var(--text)', fontFamily: 'inherit' }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Physical Button Diagnostics</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>SOS & Assistant buttons: UNKNOWN (hardware pending)</div>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: 'var(--lime)', whiteSpace: 'nowrap' }}>
              Sensors <ChevronRight size={15} />
            </span>
          </button>

          {/* Feedback Preferences */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sliders size={15} color="var(--lime)" />
              <span>Feedback Preferences</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 8 }}>
              Essential physical safety & SOS warnings cannot be disabled. Changes require firmware acknowledgement.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <label style={{ flex: 1, minWidth: 130 }}>
                <div style={{ color: 'var(--muted)', marginBottom: 4 }}>Info Alerts</div>
                <select value={infoPref} onChange={(e) => setInfoPref(e.target.value)} style={{ width: '100%', padding: 6, background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <option value="enabled">Enabled</option>
                  <option value="reduced">Reduced</option>
                </select>
              </label>
              <label style={{ flex: 1, minWidth: 130 }}>
                <div style={{ color: 'var(--muted)', marginBottom: 4 }}>Verbosity</div>
                <select value={verbosity} onChange={(e) => setVerbosity(e.target.value)} style={{ width: '100%', padding: 6, background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <option value="standard">Standard</option>
                  <option value="minimal">Minimal</option>
                </select>
              </label>
            </div>
          </div>

          {/* Alert History */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={16} color="var(--lime)" />
              <span>Alert History ({history.length}/10)</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', maxHeight: 110, overflowY: 'auto' }}>
              {history.length === 0 ? 'No alert events recorded yet.' : history.map((ev) => (
                <div key={ev.id} style={{ color: priorityColor(ev.priority), marginBottom: 2 }}>
                  {ev.at} — [P{ev.priority}] {ev.category} ({ev.source}) • {ev.lifecycle}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <TabBar active="home" />
    </>
  )
}
