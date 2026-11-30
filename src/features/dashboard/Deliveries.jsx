import { useCallback, useEffect, useState } from 'react'
import { Send, AlertTriangle, RefreshCw } from 'lucide-react'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import DashboardNav from './DashboardNav.jsx'

export default function Deliveries() {
  const [deliveries, setDeliveries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const rows = await navicaneApi.listDeliveries(50, 0)
      setDeliveries(Array.isArray(rows) ? rows : [])
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to load notification deliveries.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return (
    <>
      <AppHeader
        title="Notification Deliveries"
        backTo="/dashboard"
        right={
          <button type="button" className="icon-btn" aria-label="Refresh deliveries" onClick={load}>
            <RefreshCw size={18} />
          </button>
        }
      />
      <DashboardNav active="deliveries" />
      <div className="screen" style={{ paddingTop: 12 }}>
        <p className="lead">Auditable Telegram notification attempts and delivery outcomes recorded by the backend.</p>
        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}

        {loading ? (
          <div className="empty" role="status"><span className="spinner" /></div>
        ) : deliveries.length === 0 ? (
          <div className="empty">
            <div className="empty-ico"><Send size={26} /></div>
            <div className="empty-title">No deliveries recorded</div>
            <div>Telegram notifications for SOS alerts and 10-minute updates will appear here.</div>
          </div>
        ) : (
          <div className="list">
            {deliveries.map((d) => (
              <div key={d.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong>{d.message_type} ({d.channel})</strong>
                  <Pill tone={d.status === 'SENT' ? 'ok' : d.status === 'FAILED' ? 'err' : 'warn'}>
                    {d.status}
                  </Pill>
                </div>
                <div className="kv"><span className="k">Attempts</span><span className="v">{d.attempt_count}</span></div>
                <div className="kv"><span className="k">Last attempt</span><span className="v">{d.attempted_at ? new Date(d.attempted_at).toLocaleString() : 'Pending'}</span></div>
                <div className="kv"><span className="k">Completed</span><span className="v">{d.completed_at ? new Date(d.completed_at).toLocaleString() : 'Not sent'}</span></div>
                <div className="kv"><span className="k">Message ref</span><span className="v">{d.provider_ref || 'Unavailable'}</span></div>
                {d.error_category && (
                  <div className="hint">Failure category: {d.error_category}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
