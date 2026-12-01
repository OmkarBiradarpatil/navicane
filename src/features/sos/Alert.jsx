import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MapPin,
  Check,
  X,
  CheckCircle2,
  AlertTriangle,
  Home as HomeIcon,
  ShieldOff,
  ShieldAlert,
  ExternalLink,
  Clock,
} from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { sendAlert, getMockLocation } from '../../services/alertService.js'
import { navicaneApi } from '../../services/apiClient.js'
import { acquireBestDeviceLocation } from '../../services/locationEngine.js'
import NavicaneMap from '../../components/maps/NavicaneMap.jsx'
import { Pill, initials } from '../../components/ui/ui.jsx'

export default function Alert() {
  const { navigate, params } = useRouter()
  const { state, auth, addHistory } = useStore()
  const contacts = state.contacts.length ? state.contacts : [{ id: 'demo', name: 'Authorized Caregivers', phone: '' }]
  const isTest = params.mode === 'test'
  const preview = params.view // 'progress' | 'success' | 'partial'

  const [phase, setPhase] = useState('progress') // progress | result
  const [activeStage, setActiveStage] = useState(1) // 1..5
  const [gpsStage, setGpsStage] = useState('Requesting permission')
  const [capturedLoc, setCapturedLoc] = useState(null)
  const [gpsError, setGpsError] = useState('')
  const [contactStatus, setContactStatus] = useState({}) // id -> 'ok' | 'fail'
  const [locLabel, setLocLabel] = useState('')
  const [result, setResult] = useState(null)
  const [backendSession, setBackendSession] = useState(null)
  const [deliveries, setDeliveries] = useState([])
  const [backendError, setBackendError] = useState('')
  const [updatingLoc, setUpdatingLoc] = useState(false)
  const [stopping, setStopping] = useState(false)
  const loggedRef = useRef(false)
  const triggeredRef = useRef(false)

  const refreshDeliveries = useCallback(async (sid) => {
    try {
      const list = await navicaneApi.listSessionDeliveries(sid)
      setDeliveries(Array.isArray(list) ? list : [])
    } catch {}
  }, [])

  useEffect(() => {
    if (preview === 'progress') {
      setPhase('progress')
      setActiveStage(4)
      setContactStatus({ [contacts[0]?.id]: 'ok' })
      return
    }
    if (preview === 'success' || preview === 'partial') {
      const forced = preview
      const results = contacts.map((c, i) => ({ contact: c, ok: forced === 'success' ? true : i !== contacts.length - 1 }))
      const delivered = results.filter((r) => r.ok).length
      setResult({ outcome: forced, delivered, total: contacts.length, results, location: getMockLocation() })
      setPhase('result')
      setActiveStage(5)
      return
    }

    if (auth?.token && !isTest) {
      let alive = true

      ;(async () => {
        setActiveStage(2)
        const gps = state.settings.shareLocation
          ? await acquireBestDeviceLocation({
              windowMs: 6000,
              targetAccuracyMeters: 25,
              onStage: (stg) => { if (alive) setGpsStage(stg) },
            })
          : { ok: false, error: 'Location sharing disabled in settings' }

        if (!alive) return
        if (gps.ok) {
          setCapturedLoc(gps.location)
          setGpsError('')
          const accTxt = gps.location.accuracy_meters != null ? `±${Math.round(gps.location.accuracy_meters)}m` : 'accuracy unknown'
          setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (${accTxt})`)
        } else {
          setCapturedLoc(null)
          setGpsError(gps.error || 'Location unavailable')
          setLocLabel(`Location unavailable (${gps.error || 'unavailable'})`)
        }

        setActiveStage(3)
        try {
          const idem = `home-sos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          const res = await navicaneApi.createSos({
            trigger_source: state.trigger === 'bluetooth' ? 'ble_button' : 'app',
            idempotency_key: idem,
            location: gps.ok
              ? {
                  latitude: gps.location.latitude,
                  longitude: gps.location.longitude,
                  accuracy_meters: gps.location.accuracy_meters,
                  captured_at: gps.location.captured_at,
                  source: gps.location.source,
                }
              : null,
          })
          if (!alive) return
          const sess = res.session
          setBackendSession(sess)

          setActiveStage(4)
          const delList = await navicaneApi.listSessionDeliveries(sess.id).catch(() => [])
          if (!alive) return
          setDeliveries(Array.isArray(delList) ? delList : [])

          const sentCount = (delList || []).filter((d) => d.status === 'SENT').length
          const totalCount = (delList || []).length
          const outcome = totalCount === 0 ? 'failed' : sentCount === totalCount ? 'success' : sentCount > 0 ? 'partial' : 'failed'

          setResult({
            outcome,
            delivered: sentCount,
            total: totalCount,
            results: [],
            location: gps.ok
              ? { label: `${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)}` }
              : { label: 'Location unavailable' },
          })
          setActiveStage(5)
          setPhase('result')

          if (!loggedRef.current) {
            loggedRef.current = true
            addHistory({
              type: 'alert',
              result: outcome,
              delivered: sentCount,
              total: totalCount,
              trigger: 'Home SOS button',
              location: gps.ok ? `${gps.location.latitude.toFixed(4)}, ${gps.location.longitude.toFixed(4)}` : 'Unavailable',
            })
          }
        } catch (err) {
          if (!alive) return
          setBackendError(err.message || 'Failed to create SOS session on backend.')
          setPhase('result')
        }
      })()

      return () => { alive = false }
    }

    // Test-mode / unauthenticated dry-run
    let alive = true
    setActiveStage(2)
    sendAlert({
      contacts,
      forceOutcome: undefined,
      shareLocation: state.settings.shareLocation,
      relayUrl: state.webhook.url,
      test: isTest,
      onStep: (s) => {
        if (!alive) return
        if (s.stage === 'locating') setActiveStage(2)
        if (s.stage === 'sending') { setActiveStage(4); if (s.location) setLocLabel(s.location.label) }
        if (s.stage === 'contact') setContactStatus((cs) => ({ ...cs, [s.contact.id]: s.ok ? 'ok' : 'fail' }))
      },
    }).then((r) => {
      if (!alive) return
      setResult(r)
      setActiveStage(5)
      setPhase('result')
      if (!loggedRef.current) {
        loggedRef.current = true
        addHistory({
          type: isTest ? 'test' : 'alert',
          result: r.outcome,
          delivered: r.delivered,
          total: r.total,
          trigger: isTest ? 'Test system' : 'Held SOS button',
          location: r.location.label,
        })
      }
    })
    return () => { alive = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Foreground 10-minute automatic GPS update loop while sharing is ACTIVE
  useEffect(() => {
    if (!backendSession || backendSession.sharing_status !== 'ACTIVE' || !auth?.token) return
    const intervalId = setInterval(async () => {
      const gps = await acquireBestDeviceLocation({ windowMs: 6000, targetAccuracyMeters: 25 })
      if (gps.ok) {
        try {
          await navicaneApi.submitSosLocation(backendSession.id, {
            latitude: gps.location.latitude,
            longitude: gps.location.longitude,
            accuracy_meters: gps.location.accuracy_meters,
            captured_at: gps.location.captured_at,
            source: gps.location.source,
          })
          setCapturedLoc(gps.location)
          setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (10m auto update)`)
          await refreshDeliveries(backendSession.id)
        } catch {}
      }
    }, 10 * 60 * 1000)
    return () => clearInterval(intervalId)
  }, [backendSession, auth?.token, refreshDeliveries])

  async function handleSendFreshGps() {
    if (!backendSession || updatingLoc) return
    setUpdatingLoc(true)
    try {
      const gps = await acquireBestDeviceLocation({ windowMs: 8000, targetAccuracyMeters: 25 })
      if (gps.ok) {
        await navicaneApi.submitSosLocation(backendSession.id, {
          latitude: gps.location.latitude,
          longitude: gps.location.longitude,
          accuracy_meters: gps.location.accuracy_meters,
          captured_at: gps.location.captured_at,
          source: gps.location.source,
        })
        setCapturedLoc(gps.location)
        setGpsError('')
        const accTxt = gps.location.accuracy_meters != null ? `±${Math.round(gps.location.accuracy_meters)}m` : 'accuracy unknown'
        setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (${accTxt}, updated now)`)
        await refreshDeliveries(backendSession.id)
      } else {
        setGpsError(gps.error)
      }
    } catch (err) {
      setBackendError(err.message || 'Unable to submit location update.')
    } finally {
      setUpdatingLoc(false)
    }
  }

  async function handleStopSharing() {
    if (!backendSession || stopping) return
    setStopping(true)
    try {
      const res = await navicaneApi.stopSosSharing(backendSession.id)
      setBackendSession(res.session)
    } catch (err) {
      setBackendError(err.message || 'Failed to stop location sharing.')
    } finally {
      setStopping(false)
    }
  }

  const stages = [
    { id: 1, title: 'SOS Activated', desc: 'Emergency trigger accepted' },
    { id: 2, title: 'Capturing Location', desc: capturedLoc ? `${capturedLoc.quality?.label} (±${Math.round(capturedLoc.accuracy_meters || 0)}m)` : gpsError || gpsStage },
    { id: 3, title: 'Creating Emergency Session', desc: backendSession ? `Session ${backendSession.id.slice(0, 8)}… persisted` : 'Persisting in NAVICANE backend' },
    { id: 4, title: 'Notifying Caregivers', desc: deliveries.length > 0 ? `${deliveries.filter((d) => d.status === 'SENT').length}/${deliveries.length} Telegram alerts sent` : 'Dispatching Telegram alerts' },
    { id: 5, title: 'SOS Active', desc: backendSession ? 'Backend confirmed active emergency' : isTest ? 'System test complete' : 'Awaiting confirmation' },
  ]

  if (phase === 'progress') {
    return (
      <div className="screen" style={{ paddingTop: 18 }} role="status" aria-live="polite">
        <div
          className="card"
          style={{
            borderColor: '#DC2626',
            background: 'rgba(220, 38, 38, 0.08)',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <ShieldAlert size={28} color="#DC2626" />
          <div>
            <h1 className="title" style={{ margin: 0, fontSize: 20 }}>
              {isTest ? 'NAVICANE SYSTEM TEST' : 'NAVICANE EMERGENCY SOS'}
            </h1>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {isTest ? 'Dry-run verification — no real alerts sent' : 'Executing live emergency response pipeline…'}
            </div>
          </div>
        </div>

        {/* 5-Stage Progress Tracker */}
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {stages.map((st) => {
              const done = activeStage > st.id
              const current = activeStage === st.id
              return (
                <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: 10, opacity: activeStage < st.id ? 0.45 : 1 }}>
                  <span
                    className={`state-ico ${done ? 'ok' : current ? 'wait' : ''}`}
                    style={{ width: 26, height: 26, flexShrink: 0 }}
                  >
                    {done ? <Check size={14} /> : current ? <span className="spinner" /> : <Clock size={14} />}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{st.title}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{st.desc}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Location Progress Panel */}
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong style={{ fontSize: 13.5 }}>Location Status</strong>
            <Pill tone={capturedLoc ? capturedLoc.quality?.tone || 'ok' : 'warn'}>
              {capturedLoc ? capturedLoc.quality?.label : 'ACQUIRING'}
            </Pill>
          </div>
          <div className="muted" style={{ fontSize: 12.5 }}>
            {locLabel || gpsStage}
          </div>
        </div>
      </div>
    )
  }

  const allOk = result?.outcome === 'success'
  const sentCount = deliveries.filter((d) => d.status === 'SENT').length

  return (
    <div className="screen" style={{ paddingTop: 18 }} aria-live="polite">
      <div className={`result-head ${backendError ? 'partial' : allOk ? 'ok' : 'partial'}`} style={{ marginBottom: 14 }}>
        <div className="result-ico">
          {allOk ? <CheckCircle2 size={32} /> : <AlertTriangle size={32} />}
        </div>
        <h1 className="title" style={{ margin: '0 0 4px', fontSize: 22 }}>
          {backendError
            ? 'SOS Error'
            : isTest
            ? 'System Test Complete'
            : 'NAVICANE SOS ACTIVE'}
        </h1>
        <p className="lead" style={{ margin: 0, fontSize: 13.5 }}>
          {backendError
            ? backendError
            : isTest
            ? 'Everything is working. No real alerts were sent.'
            : backendSession
            ? `Session ${backendSession.id.slice(0, 8)}… · ${sentCount} of ${deliveries.length} Telegram alerts delivered.`
            : `${result?.delivered || 0} of ${result?.total || 0} contacts reached.`}
        </p>
      </div>

      {/* Location Panel + MapLibre Preview */}
      {capturedLoc && (
        <NavicaneMap
          locations={[
            {
              id: 'sos-live-loc',
              latitude: capturedLoc.latitude,
              longitude: capturedLoc.longitude,
              accuracy_meters: capturedLoc.accuracy_meters,
              captured_at: capturedLoc.captured_at,
              source: capturedLoc.source,
              freshness: 'FRESH',
            },
          ]}
          mode="sos"
          height={190}
          showTrail={false}
        />
      )}

      {backendSession && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="kv"><span className="k">Emergency State</span><span className="v">{backendSession.emergency_status}</span></div>
          <div className="kv"><span className="k">Location Sharing</span><span className="v">{backendSession.sharing_status}</span></div>
          <div className="kv">
            <span className="k">Location</span>
            <span className="v">{locLabel || backendSession.location_availability}</span>
          </div>
          {capturedLoc && (
            <div className="kv">
              <span className="k">Source & Quality</span>
              <span className="v">{capturedLoc.source} ({capturedLoc.quality?.label})</span>
            </div>
          )}
          <div className="kv">
            <span className="k">10-Min Auto Update</span>
            <span className="v">{backendSession.sharing_status === 'ACTIVE' ? 'Active (foreground + Celery)' : 'Stopped'}</span>
          </div>
        </div>
      )}

      {/* Caregiver Notification Panel */}
      {deliveries.length > 0 && (
        <div className="list" style={{ marginBottom: 12 }}>
          {deliveries.map((d) => (
            <div key={d.id} className="row">
              <div className="avatar">TG</div>
              <div className="row-main">
                <div className="row-title">Caregiver {d.caregiver_user_id.slice(0, 8)}…</div>
                <div className="row-sub">
                  {d.status === 'SENT' ? 'Telegram alert delivered' : d.last_error || d.status}
                </div>
              </div>
              <span className={`state-ico ${d.status === 'SENT' ? 'ok' : 'fail'}`}>
                {d.status === 'SENT' ? <Check size={16} /> : <X size={16} />}
              </span>
            </div>
          ))}
        </div>
      )}

      {!backendSession && result?.results?.length > 0 && (
        <div className="list">
          {result.results.map((r) => (
            <div key={r.contact.id} className="row">
              <div className="avatar">{initials(r.contact.name)}</div>
              <div className="row-main">
                <div className="row-title">{r.contact.name}</div>
                <div className="row-sub">{r.ok ? 'Notified' : 'Could not reach'}</div>
              </div>
              <span className={`state-ico ${r.ok ? 'ok' : 'fail'}`}>
                {r.ok ? <Check size={16} /> : <X size={16} />}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-auto" style={{ paddingTop: 14 }}>
        <div className="btn-stack">
          {backendSession && (
            <button className="btn btn-primary" onClick={() => navigate('/sos/live')}>
              <ExternalLink size={18} /> Open Active SOS Console
            </button>
          )}
          {backendSession && backendSession.sharing_status === 'ACTIVE' && (
            <>
              <button className="btn btn-secondary" onClick={handleSendFreshGps} disabled={updatingLoc}>
                <MapPin size={18} /> {updatingLoc ? 'Capturing GPS…' : 'Send Fresh GPS Update Now'}
              </button>
              <button className="btn btn-danger" onClick={handleStopSharing} disabled={stopping}>
                <ShieldOff size={18} /> {stopping ? 'Stopping…' : 'Stop Location Sharing'}
              </button>
            </>
          )}
          <button className="btn btn-secondary" onClick={() => navigate('/home')}>
            <HomeIcon size={18} /> Back to Home
          </button>
        </div>
      </div>
    </div>
  )
}
