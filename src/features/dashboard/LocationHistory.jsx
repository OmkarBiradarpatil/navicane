import { useCallback, useEffect, useState } from 'react'
import { MapPin, AlertTriangle } from 'lucide-react'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import NavicaneMap from '../../components/maps/NavicaneMap.jsx'
import DashboardNav from './DashboardNav.jsx'

export default function LocationHistory() {
  const [sessions, setSessions] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [locations, setLocations] = useState([])
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const PAGE_SIZE = 20

  const loadSessions = useCallback(async () => {
    try {
      const list = await navicaneApi.listSosHistory(25, 0)
      const arr = Array.isArray(list) ? list : []
      setSessions(arr)
      if (arr[0] && !selectedId) setSelectedId(arr[0].id)
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to load SOS sessions.')
    } finally {
      setLoading(false)
    }
  }, [selectedId])

  useEffect(() => { loadSessions() }, [loadSessions])

  useEffect(() => {
    if (!selectedId) { setLocations([]); return }
    navicaneApi
      .listSosLocations(selectedId, PAGE_SIZE, offset)
      .then((rows) => setLocations(Array.isArray(rows) ? rows : []))
      .catch((err) => setError(err.message || 'Unable to load locations.'))
  }, [selectedId, offset])

  return (
    <>
      <AppHeader title="Location History" backTo="/dashboard" />
      <DashboardNav active="locations" />
      <div className="screen" style={{ paddingTop: 12 }}>
        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}

        {sessions.length > 0 && (
          <div className="field">
            <label htmlFor="loc-session-select">SOS Session</label>
            <select
              id="loc-session-select"
              className="select"
              value={selectedId}
              onChange={(e) => { setSelectedId(e.target.value); setOffset(0) }}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {new Date(s.started_at).toLocaleString()} · {s.emergency_status} ({s.sharing_status})
                </option>
              ))}
            </select>
          </div>
        )}

        {loading ? (
          <div className="empty" role="status"><span className="spinner" /></div>
        ) : locations.length === 0 ? (
          <div className="empty">
            <div className="empty-ico"><MapPin size={26} /></div>
            <div className="empty-title">No location records</div>
            <div>Location points appear here only after valid GPS coordinates are submitted for an SOS session.</div>
          </div>
        ) : (
          <>
            <NavicaneMap locations={locations} mode="history" height={260} />
            <div className="list">
              {locations.map((loc) => (
                <div key={loc.id} className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong>{loc.source}</strong>
                    <Pill tone={loc.freshness === 'FRESH' ? 'ok' : loc.freshness === 'STALE' ? 'warn' : 'err'}>
                      {loc.freshness}
                    </Pill>
                  </div>
                  <div className="kv">
                    <span className="k">Coordinates</span>
                    <span className="v">
                      {loc.latitude != null && loc.longitude != null
                        ? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}`
                        : 'Unavailable'}
                    </span>
                  </div>
                  <div className="kv">
                    <span className="k">Captured</span>
                    <span className="v">{loc.captured_at ? new Date(loc.captured_at).toLocaleString() : 'Unavailable'}</span>
                  </div>
                  <div className="kv">
                    <span className="k">Accuracy</span>
                    <span className="v">{loc.accuracy_meters != null ? `±${Math.round(loc.accuracy_meters)} m` : 'Unavailable'}</span>
                  </div>
                  {loc.latitude != null && loc.longitude != null && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${loc.latitude}&mlon=${loc.longitude}#map=16/${loc.latitude}/${loc.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary)', display: 'inline-block', marginTop: 8 }}
                    >
                      Open in OpenStreetMap
                    </a>
                  )}
                </div>
              ))}
            </div>

            <div className="btn-row" style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-secondary" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}>
                Previous
              </button>
              <button type="button" className="btn btn-secondary" disabled={locations.length < PAGE_SIZE} onClick={() => setOffset((o) => o + PAGE_SIZE)}>
                Next
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
