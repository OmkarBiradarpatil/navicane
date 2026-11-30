import { useState, useEffect, useRef, useCallback } from 'react'
import { Activity, Bluetooth, BluetoothOff, AlertTriangle, CheckCircle2, Radio, RefreshCw, ArrowLeft } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { TabBar } from '../../components/ui/ui.jsx'
import { bleSupported, connectNavicaneTelemetry } from '../../devices/ble/ble.js'
import { createMockTelemetryController, DEFAULT_MOCK_CHANNELS } from '../../devices/ble/mockTelemetry.js'

const CHANNELS = ['FRONT', 'LEFT', 'RIGHT', 'DOWNWARD']
const HISTORY_LIMIT = 30
const STALE_THRESHOLD_MS = 1500

function RollingChart({ history, channel }) {
  const validPoints = history.filter((pt) => pt[channel] !== null && pt[channel] !== undefined)
  if (validPoints.length === 0) {
    return (
      <div style={{ fontSize: 11, color: 'var(--muted)', padding: '6px 0' }}>
        Waiting for telemetry…
      </div>
    )
  }

  const w = 240
  const h = 36
  const maxCm = 200
  const points = history.slice(-HISTORY_LIMIT)

  const segments = []
  let current = []
  points.forEach((pt, idx) => {
    const x = points.length > 1 ? (idx / (HISTORY_LIMIT - 1)) * w : 0
    const val = pt[channel]
    if (val === null || val === undefined) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
    } else {
      const clamped = Math.min(maxCm, Math.max(0, val))
      const y = h - (clamped / maxCm) * (h - 6) - 3
      current.push(`${x.toFixed(1)},${y.toFixed(1)}`)
    }
  })
  if (current.length > 0) segments.push(current)

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 36, background: 'rgba(0,0,0,0.25)', borderRadius: 6, marginTop: 4 }}>
      {segments.map((seg, i) => (
        <polyline
          key={i}
          fill="none"
          stroke="var(--lime)"
          strokeWidth="2"
          strokeLinejoin="round"
          points={seg.join(' ')}
        />
      ))}
    </svg>
  )
}

export default function SensorMonitor() {
  const { back } = useRouter()
  const [mode, setMode] = useState('ble')
  const [connState, setConnState] = useState('disconnected')
  const [deviceName, setDeviceName] = useState('Not connected')
  const [lastCommMs, setLastCommMs] = useState(null)
  const [lastError, setLastError] = useState(null)
  const [events, setEvents] = useState([])
  const [sensors, setSensors] = useState({})
  const [history, setHistory] = useState([])
  const [mockCfg, setMockCfg] = useState(DEFAULT_MOCK_CHANNELS)

  const bleConnRef = useRef(null)
  const mockCtrlRef = useRef(null)

  const pushEvent = useCallback((msg) => {
    setEvents((prev) => [{ id: Date.now() + Math.random(), at: new Date().toLocaleTimeString(), msg }, ...prev].slice(0, 8))
  }, [])

  const handleFrame = useCallback((frame) => {
    setLastCommMs(Date.now())
    setSensors(frame.sensors || {})
    setHistory((prev) => [
      ...prev.slice(-(HISTORY_LIMIT - 1)),
      {
        FRONT: frame.sensors?.FRONT?.distanceCm ?? null,
        LEFT: frame.sensors?.LEFT?.distanceCm ?? null,
        RIGHT: frame.sensors?.RIGHT?.distanceCm ?? null,
        DOWNWARD: frame.sensors?.DOWNWARD?.distanceCm ?? null,
      },
    ])
  }, [])

  useEffect(() => {
    return () => {
      if (bleConnRef.current) bleConnRef.current.disconnect()
      if (mockCtrlRef.current) mockCtrlRef.current.disconnect()
    }
  }, [])

  const connectRealBle = async () => {
    setLastError(null)
    if (mockCtrlRef.current) mockCtrlRef.current.disconnect()
    setMode('ble')
    try {
      const conn = await connectNavicaneTelemetry({
        onTelemetry: handleFrame,
        onError: (err) => {
          setLastError(err)
          pushEvent(`Error: ${err}`)
        },
        onStateChange: (st) => {
          setConnState(st)
          pushEvent(`BLE state: ${st}`)
        },
      })
      bleConnRef.current = conn
      setDeviceName(conn.deviceName)
    } catch (e) {
      setConnState('disconnected')
      setLastError(e?.message || 'BLE connection failed')
      pushEvent(`BLE error: ${e?.message || 'failed'}`)
    }
  }

  const startMock = () => {
    setLastError(null)
    if (bleConnRef.current) bleConnRef.current.disconnect()
    setMode('mock')
    setDeviceName('Mock-Navicane-Sim')
    if (!mockCtrlRef.current) {
      mockCtrlRef.current = createMockTelemetryController({
        onFrame: handleFrame,
        onError: (err) => {
          setLastError(err)
          pushEvent(`Mock rejected: ${err}`)
        },
        onStateChange: (st) => {
          setConnState(st)
          pushEvent(`Simulation: ${st}`)
        },
      })
    }
    mockCtrlRef.current.connect()
  }

  const disconnectAll = () => {
    if (bleConnRef.current) {
      bleConnRef.current.disconnect()
      bleConnRef.current = null
    }
    if (mockCtrlRef.current) {
      mockCtrlRef.current.disconnect()
    }
    setConnState('disconnected')
  }

  const updateMockChannel = (ch, patch) => {
    setMockCfg((prev) => {
      const next = { ...prev, [ch]: { ...prev[ch], ...patch } }
      if (mockCtrlRef.current) mockCtrlRef.current.setChannel(ch, patch)
      return next
    })
  }

  const now = Date.now()
  const healthyCount = CHANNELS.filter((c) => sensors[c]?.health === 'OK' && sensors[c]?.quality === 'OK').length
  const degradedCount = CHANNELS.filter((c) => sensors[c]?.health === 'DEG').length
  const isWebBleSupported = bleSupported()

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
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Sensor Monitoring</h1>
          </div>
          <Activity size={18} color="var(--lime)" />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!isWebBleSupported && (
            <div className="card" style={{ borderColor: '#f59e0b', fontSize: 12.5, color: '#fcd34d' }}>
              <strong>Browser Limitation:</strong> Web Bluetooth is not supported in this browser (e.g. iOS Safari or Firefox). Use Chromium on Desktop/Android over HTTPS/localhost, or use <strong>Simulate</strong> below.
            </div>
          )}

          {mode === 'mock' && connState === 'connected' && (
            <div className="card" style={{ borderColor: 'var(--lime)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Radio size={16} color="var(--lime)" />
              <span><strong>SIMULATED TELEMETRY</strong> — Mock data only; not physical ESP32 hardware.</span>
            </div>
          )}

          {/* Device Connection Card */}
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                {connState === 'connected' ? <Bluetooth size={17} color="var(--lime)" /> : <BluetoothOff size={17} color="var(--muted)" />}
                <span>{deviceName}</span>
              </div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                <span className={`dotmark ${connState === 'connected' ? 'ok' : 'warn'}`} />
                {connState.toUpperCase()}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
              Last communication: {lastCommMs ? new Date(lastCommMs).toLocaleTimeString() : 'Never'}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={connectRealBle} disabled={!isWebBleSupported || connState === 'connecting'} style={{ flex: 1, minWidth: 110 }}>
                Connect ESP32
              </button>
              <button className="btn btn-secondary" onClick={startMock} style={{ flex: 1, minWidth: 100 }}>
                Simulate
              </button>
              <button className="btn btn-secondary" onClick={disconnectAll} disabled={connState === 'disconnected'}>
                Disconnect
              </button>
            </div>
          </div>

          {/* 4 Sensor Cards (2-column grid on mobile) */}
          <div className="status-grid">
            {CHANNELS.map((ch) => {
              const s = sensors[ch]
              const isStale = s ? (now - s.timestampMs > STALE_THRESHOLD_MS && mode === 'ble') : false
              const isDeg = s?.health === 'DEG'
              const isInvalid = !s || s.distanceCm === null || s.quality !== 'OK'
              const statusLabel = isDeg ? 'DEGRADED' : (isStale ? 'STALE' : (s?.quality || 'NO DATA'))

              return (
                <div key={ch} className="card" style={{ padding: 12, borderColor: isDeg ? '#ef4444' : 'var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, fontSize: 12, color: 'var(--muted)' }}>{ch}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: isDeg ? '#f87171' : (isInvalid ? '#fbbf24' : 'var(--lime)') }}>
                      {statusLabel}
                    </span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 2 }}>
                    {s && s.distanceCm !== null ? `${s.distanceCm} cm` : '--'}
                  </div>
                  <RollingChart history={history} channel={ch} />
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                    Health: {s?.health || 'UNKNOWN'}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Mock Controls */}
          {mode === 'mock' && (
            <div className="card">
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Mock Sensor Controls</span>
                <button
                  type="button"
                  onClick={() => mockCtrlRef.current?.triggerMalformed()}
                  style={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, border: '1px solid #ef4444', color: '#f87171', background: 'transparent', cursor: 'pointer' }}
                >
                  Inject Malformed
                </button>
              </div>
              {CHANNELS.map((ch) => (
                <div key={ch} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 12 }}>
                  <span style={{ width: 68, fontWeight: 600 }}>{ch}</span>
                  <input
                    type="range"
                    min={5}
                    max={200}
                    value={mockCfg[ch].distanceCm}
                    onChange={(e) => updateMockChannel(ch, { distanceCm: Number(e.target.value) })}
                    style={{ flex: 1 }}
                  />
                  <select
                    value={mockCfg[ch].mode}
                    onChange={(e) => updateMockChannel(ch, { mode: e.target.value })}
                    style={{ fontSize: 11, padding: '2px 4px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 6 }}
                  >
                    <option value="valid">Valid</option>
                    <option value="timeout">Timeout</option>
                    <option value="invalid">Out-of-Range</option>
                    <option value="degraded">Degraded</option>
                    <option value="stale">Stale</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* System Diagnostics */}
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity size={16} color="var(--lime)" />
              <span>System Diagnostics</span>
            </div>
            <div style={{ display: 'flex', gap: 12, fontSize: 12, marginBottom: 8, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--lime)' }}>
                <CheckCircle2 size={14} /> Healthy: {healthyCount}/4
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: degradedCount > 0 ? '#f87171' : 'var(--muted)' }}>
                <AlertTriangle size={14} /> Degraded: {degradedCount}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--muted)' }}>
                <RefreshCw size={14} /> History: {history.length}/{HISTORY_LIMIT}
              </span>
            </div>
            {lastError && (
              <div style={{ fontSize: 12, color: '#f87171', background: 'rgba(239,68,68,0.12)', padding: 8, borderRadius: 8, marginBottom: 8, wordBreak: 'break-word' }}>
                Latest error: {lastError}
              </div>
            )}
            <div style={{ fontSize: 11, color: 'var(--muted)', maxHeight: 90, overflowY: 'auto', wordBreak: 'break-word' }}>
              {events.length === 0 ? 'No connection events yet.' : events.map((ev) => (
                <div key={ev.id}>{ev.at} — {ev.msg}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <TabBar active="home" />
    </>
  )
}
