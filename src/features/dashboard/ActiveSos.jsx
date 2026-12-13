import { useCallback, useEffect, useState } from 'react'
import { ShieldAlert, MapPin, StopCircle, AlertTriangle, RefreshCw, CheckCircle2 } from 'lucide-react'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import { bleConnectionManager } from '../../devices/ble/bleConnectionManager.js'
import { useStore } from '../../store/store.jsx'
import NavicaneMap from '../../components/maps/NavicaneMap.jsx'
import DashboardNav from './DashboardNav.jsx'

function osmUrl(lat, lon) {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`
}

export default function ActiveSos() {
  const { auth } = useStore()
  const [sessions, setSessions] = useState([])
  const [locations, setLocations] = useState([])
  const [deliveries, setDeliveries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [confirmStopId, setConfirmStopId] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const active = await navicaneApi.listActiveSos()
      const list = Array.isArray(active) ? active : []
      setSessions(list)
      if (list[0]) {
        const [locs, dels] = await Promise.all([
          navicaneApi.listSosLocations(list[0].id, 10, 0),
          navicaneApi.listSessionDeliveries(list[0].id),
        ])
        setLocations(Array.isArray(locs) ? locs : [])
        setDeliveries(Array.isArray(dels) ? dels : [])
      } else {
        setLocations([])
        setDeliveries([])
      }
      setError('')
    } catch (err) {
      setError(err.message || 'Failed to load active SOS sessions.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 10000)
    return () => clearInterval(timer)
  }, [load])

  async function handleStartSos() {
    setBusy(true)
    setError('')
    setStatusMsg('')
    try {
      const idempotency_key = `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await navicaneApi.createSos({ trigger_source: 'web_dashboard', idempotency_key })
      setStatusMsg('SOS session created on backend.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSendCurrentGps(sessionId) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is unavailable in this browser.')
      return
    }
    setBusy(true)
    setError('')
    setStatusMsg('')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await navicaneApi.submitSosLocation(sessionId, {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy_meters: pos.coords.accuracy,
            captured_at: new Date(pos.timestamp).toISOString(),
            source: 'web_geolocation',
          })
          setStatusMsg('Fresh location recorded.')
          await load()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      },
      () => {
        setError('Location permission denied or unavailable. No fabricated coordinates were sent.')
        setBusy(false)
      },
      { enableHighAccuracy: true, timeout: 9000 }
    )
  }

  async function handleConfirmStop(sessionId) {
    setBusy(true)
    setError('')
    setStatusMsg('')
    try {
      const res = await navicaneApi.stopSosSharing(sessionId)
      await bleConnectionManager.resetDeviceToNormal()
      setConfirmStopId(null)
      setStatusMsg(
        res.already_stopped
          ? 'Location sharing was already stopped.'
          : 'Location sharing stopped. Scheduled updates cancelled; emergency record remains auditable.'
      )
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const active = sessions[0]
  const latestLoc = locations[0]
  const latestDel = deliveries[0]

  return (
    <>
      <AppHeader
        title="Active SOS"
        backTo="/dashboard"
        right={
          <button type="button" className="icon-btn" aria-label="Refresh active SOS" onClick={load}>
            <RefreshCw size={18} />
          </button>
        }
      />
      <DashboardNav active="sos" />
      <div className="screen" style={{ paddingTop: 12 }}>
        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}
        {statusMsg && <Banner tone="ok" icon={<CheckCircle2 size={18} />}>{statusMsg}</Banner>}

        {loading ? (
          <div className="empty" role="status"><span className="spinner" /></div>
        ) : active ? (
          <>
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="kv"><span className="k">Session ID</span><span className="v"><code>{active.id.slice(0, 12)}…</code></span></div>
              <div className="kv"><span className="k">Started</span><span className="v">{new Date(active.started_at).toLocaleString()}</span></div>
              <div className="kv">
                <span className="k">Emergency state</span>
                <span className="v"><Pill tone="err">{active.emergency_status}</Pill></span>
              </div>
              <div className="kv">
                <span className="k">Location sharing</span>
                <span className="v">
                  <Pill tone={active.sharing_status === 'ACTIVE' ? 'warn' : 'default'}>{active.sharing_status}</Pill>
                </span>
              </div>
              <div className="kv"><span className="k">Trigger source</span><span className="v">{active.trigger_source}</span></div>
              <div className="kv">
                <span className="k">Next scheduled update</span>
                <span className="v">{active.next_update_at ? new Date(active.next_update_at).toLocaleTimeString() : 'Stopped'}</span>
              </div>
            </div>

            <div className="section-label">Emergency Location Map</div>
            <NavicaneMap locations={locations} mode="sos" height={250} />

            <div className="section-label">Latest Location</div>
            <div className="card" style={{ marginBottom: 14 }}>
              {latestLoc && latestLoc.latitude != null ? (
                <>
                  <div className="kv">
                    <span className="k">Freshness</span>
                    <span className="v">
                      <Pill tone={latestLoc.freshness === 'FRESH' ? 'ok' : 'warn'}>{latestLoc.freshness}</Pill>
                    </span>
                  </div>
                  <div className="kv">
                    <span className="k">Coordinates</span>
                    <span className="v">{latestLoc.latitude.toFixed(5)}, {latestLoc.longitude.toFixed(5)}</span>
                  </div>
                  <div className="kv">
                    <span className="k">Captured</span>
                    <span className="v">{latestLoc.captured_at ? new Date(latestLoc.captured_at).toLocaleString() : 'Unavailable'}</span>
                  </div>
                  <div className="kv">
                    <span className="k">Accuracy</span>
                    <span className="v">{latestLoc.accuracy_meters != null ? `±${Math.round(latestLoc.accuracy_meters)} m` : 'Unavailable'}</span>
                  </div>
                  <a
                    href={osmUrl(latestLoc.latitude, latestLoc.longitude)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                    style={{ marginTop: 10 }}
                  >
                    <MapPin size={16} /> View on OpenStreetMap
                  </a>
                </>
              ) : (
                <div className="hint" style={{ margin: 0 }}>Location is currently unavailable ({active.location_availability}).</div>
              )}
            </div>

            <div className="section-label">Notification Status</div>
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="kv">
                <span className="k">Latest delivery</span>
                <span className="v">
                  {latestDel ? `${latestDel.message_type} · ${latestDel.status}` : 'No linked Telegram caregivers'}
                </span>
              </div>
              {latestDel?.error_category && (
                <div className="hint">Status detail: {latestDel.error_category}</div>
              )}
            </div>

            <div className="stack">
              {auth?.user?.id === active.user_id && active.sharing_status === 'ACTIVE' && (
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => handleSendCurrentGps(active.id)}>
                  <MapPin size={18} /> Submit Current Browser GPS
                </button>
              )}

              {active.sharing_status === 'ACTIVE' && (
                confirmStopId === active.id ? (
                  <div className="card" style={{ borderColor: 'var(--danger)' }}>
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>Confirm Stop Location Sharing?</div>
                    <p className="hint" style={{ marginTop: 0 }}>
                      This stops all scheduled location updates immediately. It does not falsely resolve the emergency record.
                    </p>
                    <div className="btn-row">
                      <button type="button" className="btn btn-secondary" onClick={() => setConfirmStopId(null)}>Cancel</button>
                      <button type="button" className="btn btn-danger" disabled={busy} onClick={() => handleConfirmStop(active.id)}>
                        Confirm Stop
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setConfirmStopId(active.id)}>
                    <StopCircle size={18} /> Stop Location Sharing
                  </button>
                )
              )}
            </div>
          </>
        ) : (
          <div className="empty">
            <div className="empty-ico"><ShieldAlert size={28} /></div>
            <div className="empty-title">No active SOS session</div>
            <div>When an SOS is triggered from your device or account, live state will appear here.</div>
            {auth?.user?.role === 'user' && (
              <button type="button" className="btn btn-danger" style={{ marginTop: 12 }} disabled={busy} onClick={handleStartSos}>
                <ShieldAlert size={18} /> Trigger Backend SOS Session
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
