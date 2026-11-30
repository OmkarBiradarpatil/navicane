import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, AlertTriangle, ShieldAlert, Radio, Users, MapPin, Send } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import DashboardNav from './DashboardNav.jsx'

function fmtTs(iso) {
  if (!iso) return 'Not reported'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? 'Not reported' : d.toLocaleString()
}

export default function Overview() {
  const { navigate } = useRouter()
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState('')
  const [lastSyncedAt, setLastSyncedAt] = useState(null)

  const load = useCallback(async () => {
    try {
      const data = await navicaneApi.getDashboardSummary()
      setSummary(data)
      setError('')
      setStale(false)
      setLastSyncedAt(new Date().toLocaleTimeString())
    } catch (err) {
      setError(err.message || 'Failed to sync dashboard state.')
      setStale(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 15000)
    return () => clearInterval(timer)
  }, [load])

  const activeSos = summary?.active_sos
  const latestLoc = summary?.latest_location
  const latestDel = summary?.latest_delivery

  return (
    <>
      <AppHeader
        title="Overview"
        showBack={false}
        right={
          <button type="button" className="icon-btn" aria-label="Refresh overview" onClick={load}>
            <RefreshCw size={18} />
          </button>
        }
      />
      <DashboardNav active="overview" />
      <div className="screen" style={{ paddingTop: 12 }}>
        {stale && error && (
          <Banner tone="warn" icon={<AlertTriangle size={18} />}>
            <strong>Sync stale:</strong> {error}
          </Banner>
        )}
        {loading && !summary ? (
          <div className="empty" role="status">
            <span className="spinner" />
            <div>Loading canonical backend state…</div>
          </div>
        ) : summary ? (
          <>
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="kv">
                <span className="k">Account</span>
                <span className="v">{summary.user?.email}</span>
              </div>
              <div className="kv">
                <span className="k">Role</span>
                <span className="v" style={{ textTransform: 'capitalize' }}>{summary.user?.role}</span>
              </div>
              <div className="kv">
                <span className="k">Last synced</span>
                <span className="v">{lastSyncedAt || 'Unavailable'}</span>
              </div>
            </div>

            <div className="section-label">Emergency &amp; Sharing State</div>
            <div className="card" style={{ marginBottom: 14 }}>
              <div className="kv">
                <span className="k">Active SOS</span>
                <span className="v">
                  <Pill tone={activeSos ? 'err' : 'ok'}>
                    {activeSos ? activeSos.emergency_status : 'No active SOS'}
                  </Pill>
                </span>
              </div>
              <div className="kv">
                <span className="k">Location sharing</span>
                <span className="v">
                  <Pill tone={activeSos?.sharing_status === 'ACTIVE' ? 'warn' : 'default'}>
                    {activeSos ? activeSos.sharing_status : 'STOPPED / INACTIVE'}
                  </Pill>
                </span>
              </div>
              <div className="kv">
                <span className="k">Latest location freshness</span>
                <span className="v">{latestLoc ? latestLoc.freshness : 'UNAVAILABLE'}</span>
              </div>
              <div className="kv">
                <span className="k">Location captured</span>
                <span className="v">{latestLoc ? fmtTs(latestLoc.captured_at) : 'Unavailable'}</span>
              </div>
            </div>

            <div className="section-label">Connected Readiness</div>
            <div className="stack">
              <button type="button" className="row" style={{ cursor: 'pointer', textAlign: 'left' }} onClick={() => navigate('/devices')}>
                <Radio size={20} aria-hidden="true" />
                <div className="row-main">
                  <div className="row-title">Devices ({summary.device_count})</div>
                  <div className="row-sub">Last seen: {fmtTs(summary.latest_device_last_seen_at)}</div>
                </div>
              </button>

              <button type="button" className="row" style={{ cursor: 'pointer', textAlign: 'left' }} onClick={() => navigate('/caregivers')}>
                <Users size={20} aria-hidden="true" />
                <div className="row-main">
                  <div className="row-title">Caregivers ({summary.caregiver_count} active)</div>
                  <div className="row-sub">
                    Telegram linked: {summary.telegram_linked_count} · Bot {summary.telegram_configured ? 'configured' : 'not configured'}
                  </div>
                </div>
              </button>

              <button type="button" className="row" style={{ cursor: 'pointer', textAlign: 'left' }} onClick={() => navigate('/deliveries')}>
                <Send size={20} aria-hidden="true" />
                <div className="row-main">
                  <div className="row-title">Latest Notification Delivery</div>
                  <div className="row-sub">
                    {latestDel ? `${latestDel.message_type} · ${latestDel.status}` : 'No deliveries recorded'}
                  </div>
                </div>
              </button>

              <button type="button" className="btn btn-primary" onClick={() => navigate('/sos/live')}>
                <ShieldAlert size={18} /> Open Active SOS Console
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => navigate('/home')}>
                <MapPin size={18} /> Go to Local SOS Trigger
              </button>
            </div>
          </>
        ) : (
          <div className="empty">
            <div className="empty-title">Backend unavailable</div>
            <div>{error || 'Sign in with a valid backend account to view live state.'}</div>
          </div>
        )}
      </div>
    </>
  )
}
