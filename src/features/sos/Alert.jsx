import { useCallback, useEffect, useRef, useState } from 'react'
import { MapPin, Check, X, CheckCircle2, AlertTriangle, RefreshCw, Home as HomeIcon, ShieldOff } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { sendAlert, getMockLocation } from '../../services/alertService.js'
import { navicaneApi } from '../../services/apiClient.js'
import { initials } from '../../components/ui/ui.jsx'

function captureBrowserGps(timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ ok: false, reason: 'Geolocation API not supported' })
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          location: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy_meters: typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : null,
            captured_at: new Date(pos.timestamp || Date.now()).toISOString(),
            source: 'phone_gps',
          },
        })
      },
      (err) => {
        resolve({ ok: false, reason: err?.message || 'GPS permission denied or unavailable' })
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    )
  })
}

export default function Alert() {
  const { navigate, params } = useRouter()
  const { state, auth, addHistory } = useStore()
  const contacts = state.contacts.length ? state.contacts : [{ id: 'demo', name: 'Authorized Caregivers', phone: '' }]
  const isTest = params.mode === 'test'
  const preview = params.view // 'progress' | 'success' | 'partial'

  const [phase, setPhase] = useState('progress') // progress | result
  const [contactStatus, setContactStatus] = useState({}) // id -> 'ok' | 'fail'
  const [locLabel, setLocLabel] = useState('')
  const [stage, setStage] = useState('locating')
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
      setPhase('progress'); setStage('sending')
      setContactStatus({ [contacts[0]?.id]: 'ok' })
      return
    }
    if (preview === 'success' || preview === 'partial') {
      const forced = preview
      const results = contacts.map((c, i) => ({ contact: c, ok: forced === 'success' ? true : i !== contacts.length - 1 }))
      const delivered = results.filter((r) => r.ok).length
      setResult({ outcome: forced, delivered, total: contacts.length, results, location: getMockLocation() })
      setPhase('result')
      return
    }

    // Real backend-connected SOS flow when authenticated and not a local dry-run test
    if (auth?.token && !isTest) {
      if (triggeredRef.current) return
      triggeredRef.current = true
      let alive = true

      ;(async () => {
        setStage('locating')
        const gps = state.settings.shareLocation
          ? await captureBrowserGps(6000)
          : { ok: false, reason: 'Location sharing disabled in settings' }

        if (!alive) return
        if (gps.ok) {
          setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (±${Math.round(gps.location.accuracy_meters || 0)}m)`)
        } else {
          setLocLabel(`Location unavailable (${gps.reason})`)
        }

        setStage('sending')
        try {
          const idem = `home-sos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          const res = await navicaneApi.createSos({
            trigger_source: state.trigger === 'bluetooth' ? 'ble_button' : 'app',
            idempotency_key: idem,
            location: gps.ok ? gps.location : null,
          })
          if (!alive) return
          const sess = res.session
          setBackendSession(sess)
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
    sendAlert({
      contacts,
      forceOutcome: undefined,
      shareLocation: state.settings.shareLocation,
      relayUrl: state.webhook.url,
      test: isTest,
      onStep: (s) => {
        if (!alive) return
        if (s.stage === 'locating') setStage('locating')
        if (s.stage === 'sending') { setStage('sending'); if (s.location) setLocLabel(s.location.label) }
        if (s.stage === 'contact') setContactStatus((cs) => ({ ...cs, [s.contact.id]: s.ok ? 'ok' : 'fail' }))
      },
    }).then((r) => {
      if (!alive) return
      setResult(r)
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
      const gps = await captureBrowserGps(6000)
      if (gps.ok) {
        try {
          await navicaneApi.submitSosLocation(backendSession.id, gps.location)
          setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (auto 10m update)`)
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
      const gps = await captureBrowserGps(6000)
      if (gps.ok) {
        await navicaneApi.submitSosLocation(backendSession.id, gps.location)
        setLocLabel(`${gps.location.latitude.toFixed(5)}, ${gps.location.longitude.toFixed(5)} (updated now)`)
        await refreshDeliveries(backendSession.id)
      } else {
        setBackendError(gps.reason)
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

  if (phase === 'progress') {
    return (
      <div className="screen" style={{ paddingTop: 28 }}>
        <h1 className="title">{isTest ? 'Running system test' : 'Sending SOS alert'}</h1>
        <p className="lead">
          {isTest ? 'Checking everything works — no one is alerted.' : 'Capturing fresh GPS and notifying your authorized caregivers.'}
        </p>

        <div className="alert-status">
          <span className="spinner" />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>
              {stage === 'locating' ? 'Getting your location…' : 'Dispatching Telegram alerts…'}
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              {locLabel || 'High-accuracy GPS (6s timeout)'}
            </div>
          </div>
        </div>

        {!auth?.token && (
          <div className="list">
            {contacts.map((c) => {
              const st = contactStatus[c.id]
              return (
                <div key={c.id} className="row">
                  <div className="avatar">{initials(c.name)}</div>
                  <div className="row-main">
                    <div className="row-title">{c.name}</div>
                    <div className="row-sub">{c.phone || c.email || 'Authorized caregiver'}</div>
                  </div>
                  <span className={`state-ico ${st === 'ok' ? 'ok' : st === 'fail' ? 'fail' : 'wait'}`}>
                    {st === 'ok' ? <Check size={16} /> : st === 'fail' ? <X size={16} /> : <span className="spinner" />}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const allOk = result?.outcome === 'success'
  return (
    <div className="screen" style={{ paddingTop: 24 }}>
      <div className={`result-head ${allOk ? 'ok' : 'partial'}`}>
        <div className="result-ico">
          {allOk ? <CheckCircle2 size={32} /> : <AlertTriangle size={32} />}
        </div>
        <h1 className="title" style={{ margin: '0 0 4px' }}>
          {backendError
            ? 'SOS encountered an error'
            : isTest
            ? 'Test complete'
            : allOk
            ? 'Emergency SOS sent'
            : 'SOS recorded'}
        </h1>
        <p className="lead" style={{ margin: 0 }}>
          {backendError
            ? backendError
            : isTest
            ? 'Everything is working. No real alerts were sent.'
            : backendSession
            ? `Session ${backendSession.id.slice(0, 8)}… · ${result?.delivered || 0} of ${result?.total || 0} Telegram alerts delivered.`
            : allOk
            ? `All ${result?.total || 0} contacts were reached.`
            : `${result?.delivered || 0} of ${result?.total || 0} contacts reached.`}
        </p>
      </div>

      {backendSession && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="kv"><span className="k">Emergency State</span><span className="v">{backendSession.emergency_status}</span></div>
          <div className="kv"><span className="k">Location Sharing</span><span className="v">{backendSession.sharing_status}</span></div>
          <div className="kv"><span className="k">Location</span><span className="v">{locLabel || backendSession.location_availability}</span></div>
          <div className="kv"><span className="k">10-Min Auto Update</span><span className="v">{backendSession.sharing_status === 'ACTIVE' ? 'Active (foreground + Celery)' : 'Stopped'}</span></div>
        </div>
      )}

      {deliveries.length > 0 && (
        <div className="list">
          {deliveries.map((d) => (
            <div key={d.id} className="row">
              <div className="avatar">TG</div>
              <div className="row-main">
                <div className="row-title">Caregiver {d.caregiver_user_id.slice(0, 8)}…</div>
                <div className="row-sub">
                  {d.status === 'SENT' ? 'Telegram message delivered' : d.last_error || d.status}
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

      <div className="mt-auto" style={{ paddingTop: 18 }}>
        <div className="btn-stack">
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
