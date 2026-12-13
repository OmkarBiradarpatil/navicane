import { useCallback, useEffect, useState } from 'react'
import { Radio, Plus, AlertTriangle, Bluetooth as BtIcon } from 'lucide-react'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { useRouter } from '../../app/router.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import { bleConnectionManager } from '../../devices/ble/bleConnectionManager.js'
import DashboardNav from './DashboardNav.jsx'

export default function Devices() {
  const { navigate } = useRouter()
  const [devices, setDevices] = useState([])
  const [ble, setBle] = useState(() => bleConnectionManager.getSnapshot())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [label, setLabel] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await navicaneApi.listDevices()
      setDevices(Array.isArray(data) ? data : [])
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to load devices.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => bleConnectionManager.subscribe(setBle), [])

  async function handlePair(e) {
    e.preventDefault()
    if (!identifier.trim()) return
    setSubmitting(true)
    setError('')
    try {
      await navicaneApi.pairDevice({
        device_identifier: identifier.trim(),
        label: label.trim() || 'Navicane Smart Cane',
      })
      setIdentifier('')
      setLabel('')
      await load()
    } catch (err) {
      setError(err.message || 'Could not register device.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <AppHeader title="My Stick & Devices" backTo="/dashboard" />
      <DashboardNav active="devices" />
      <div className="screen" style={{ paddingTop: 12 }}>
        <p className="lead">Registered smart canes owned by your account. Telemetry is shown only when reported by the backend.</p>

        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}

        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <BtIcon size={18} color="var(--primary)" />
              <strong>Physical ESP32 (Web Bluetooth)</strong>
            </div>
            <Pill tone={ble.isConnected ? 'ok' : 'neutral'}>{ble.connectionState}</Pill>
          </div>
          <p className="hint" style={{ marginTop: 0 }}>
            {ble.isConnected
              ? `Connected to ${ble.deviceName} with BLE notifications active.`
              : 'Connect directly to a physical NAVICANE ESP32 over Chrome Web Bluetooth.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/trigger/bluetooth')}>
            <BtIcon size={18} /> {ble.isConnected ? 'Manage ESP32 Connection' : 'Connect ESP32'}
          </button>
        </div>

        <form onSubmit={handlePair} className="card" style={{ marginBottom: 16 }}>
          <div className="section-label" style={{ marginTop: 0 }}>Register Device</div>
          <div className="field">
            <label htmlFor="dev-ident">Device identifier</label>
            <input
              id="dev-ident"
              className="input"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Enter backend device ID"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="dev-label">Label (optional)</label>
            <input
              id="dev-label"
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Primary Assistive Cane"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting || !identifier.trim()}>
            <Plus size={18} /> {submitting ? 'Registering…' : 'Register device'}
          </button>
        </form>

        <div className="section-label">Paired Devices</div>
        {loading ? (
          <div className="empty" role="status"><span className="spinner" /></div>
        ) : devices.length === 0 ? (
          <div className="empty">
            <div className="empty-ico"><Radio size={26} /></div>
            <div className="empty-title">No devices registered</div>
            <div>Register your cane identifier above when provided.</div>
          </div>
        ) : (
          <div className="list">
            {devices.map((d) => (
              <div key={d.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <strong>{d.label}</strong>
                  <Pill tone={d.pairing_status === 'paired' ? 'ok' : 'warn'}>{d.pairing_status}</Pill>
                </div>
                <div className="kv"><span className="k">Identifier</span><span className="v">{d.device_identifier}</span></div>
                <div className="kv"><span className="k">Firmware</span><span className="v">{d.firmware_version || 'Not reported'}</span></div>
                <div className="kv"><span className="k">Last seen</span><span className="v">{d.last_seen_at ? new Date(d.last_seen_at).toLocaleString() : 'Not reported'}</span></div>
                <div className="kv"><span className="k">Battery</span><span className="v">Not reported</span></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
