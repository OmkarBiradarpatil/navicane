import { useEffect, useRef, useState } from 'react'
import { Users, MapPin, Radio, Wifi, WifiOff, CheckCircle2, AlertTriangle, ChevronRight, Activity, Bell, Bluetooth as BtIcon } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore, readiness } from '../../store/store.jsx'
import { AppHeader, TabBar } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'

const HOLD_MS = 1200

export default function Home() {
  const { navigate } = useRouter()
  const { state, auth } = useStore()
  const { checks: localChecks } = readiness(state)
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    let mounted = true
    if (auth?.token) {
      navicaneApi.getDashboardSummary()
        .then((data) => { if (mounted) setSummary(data) })
        .catch(() => {})
    }
    return () => { mounted = false }
  }, [auth?.token])

  const caregiverCount = summary ? summary.caregiver_count : state.contacts.length
  const tgLinkedCount = summary ? summary.telegram_linked_count : 0
  const pendingInvCount = summary ? (summary.pending_invitation_count || 0) : 0
  const hasContacts = caregiverCount > 0
  const hasTrigger = localChecks.trigger || (summary ? summary.device_count > 0 : false)
  const checks = {
    ...localChecks,
    contacts: hasContacts,
    trigger: hasTrigger,
  }
  const ready = Boolean(checks.contacts && checks.location && checks.network && checks.trigger)

  const [progress, setProgress] = useState(0)
  const holding = useRef(false)
  const raf = useRef(null)
  const startedAt = useRef(0)

  const triggerLabel = state.trigger === 'hold' ? 'Press & hold' : state.trigger === 'bluetooth' ? 'Bluetooth button' : 'Webhook'

  // Nudge the user to finish setting up a trigger or caregiver they haven't connected.
  const needsCaregiver = auth?.token && summary && caregiverCount === 0
  const needsTelegram = auth?.token && summary && caregiverCount > 0 && tgLinkedCount === 0
  const needsBt = state.trigger === 'bluetooth' && !state.bluetooth.paired && !(summary?.device_count > 0)
  const needsWh = state.trigger === 'webhook' && !state.webhook.verified
  const setup = needsCaregiver
    ? { title: 'Add an emergency caregiver', sub: 'Invite a trusted caregiver to receive SOS alerts.', cta: 'Add now', to: '/contacts/new', icon: <Users size={20} /> }
    : needsTelegram
    ? { title: 'Link caregiver Telegram', sub: 'Connect @NavicaneCareBot so SOS alerts deliver in real time.', cta: 'Link now', to: '/contacts', icon: <Bell size={20} /> }
    : needsBt
    ? { title: 'Pair your Bluetooth button', sub: 'Connect it to trigger SOS with one press.', cta: 'Pair now', to: '/trigger/bluetooth', icon: <Radio size={20} /> }
    : needsWh
    ? { title: 'Finish Wi-Fi setup', sub: 'Connect your relay to trigger SOS over the network.', cta: 'Set up', to: '/trigger/webhook', icon: <Wifi size={20} /> }
    : null

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  function beginHold() {
    if (!ready) return
    holding.current = true
    startedAt.current = performance.now()
    const tick = (now) => {
      if (!holding.current) return
      const p = Math.min(100, ((now - startedAt.current) / HOLD_MS) * 100)
      setProgress(p)
      if (p >= 100) {
        holding.current = false
        setProgress(0)
        navigate('/countdown')
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }

  function endHold() {
    holding.current = false
    cancelAnimationFrame(raf.current)
    setProgress(0)
  }

  return (
    <>
      <AppHeader showBack={false} />
      <div className="screen" style={{ paddingTop: 8 }}>
        <div className={`home-status ${ready ? 'ready' : 'notready'}`}>
          <span className="ico">{ready ? <CheckCircle2 size={19} /> : <AlertTriangle size={19} />}</span>
          {ready ? 'System ready' : 'Setup needed'}
        </div>

        {setup && (
          <button className="pair-prompt" onClick={() => navigate(setup.to)}>
            <span className="pp-ico">{setup.icon}</span>
            <span className="pp-main">
              <span className="pp-title">{setup.title}</span>
              <span className="pp-sub">{setup.sub}</span>
            </span>
            <span className="pp-cta">{setup.cta}<ChevronRight size={16} /></span>
          </button>
        )}

        <div className="sos-wrap">
          <button
            className="sos-btn"
            disabled={!ready}
            style={{ '--p': progress }}
            onPointerDown={beginHold}
            onPointerUp={endHold}
            onPointerLeave={endHold}
            onPointerCancel={endHold}
            aria-label="Send SOS — press and hold"
          >
            {progress > 0 && <span className="sos-hold-fill" />}
            <span className="sos-label">SOS</span>
            <span className="sos-sub">HOLD</span>
          </button>
          <p className="sos-instruction">
            {ready ? 'Press and hold for emergency' : 'Finish setup to enable SOS'}
          </p>
        </div>

        <div className="status-grid">
          <StatusTile
            ok={checks.contacts}
            icon={<Users size={18} />}
            label="Caregivers"
            value={
              caregiverCount > 0
                ? `${caregiverCount} · ${tgLinkedCount} TG${pendingInvCount > 0 ? ` · ${pendingInvCount} pend` : ''}`
                : pendingInvCount > 0
                ? `${pendingInvCount} pending`
                : 'None'
            }
            onClick={() => navigate('/contacts')}
          />
          <StatusTile ok={checks.location} icon={<MapPin size={18} />} label="Location"
            value={checks.location ? 'On' : 'Off'} />
          <StatusTile ok={checks.trigger} icon={<Radio size={18} />} label="Trigger" value={triggerLabel} />
          <StatusTile ok={checks.network} icon={checks.network ? <Wifi size={18} /> : <WifiOff size={18} />} label="Network"
            value={checks.network ? 'Online' : 'Offline'} />
        </div>

        <button
          type="button"
          className="card"
          onClick={() => navigate('/sensors')}
          style={{
            marginTop: 12,
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            textAlign: 'left',
            cursor: 'pointer',
            color: 'var(--text)',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="st-ico"><Activity size={18} /></span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>Sensor Monitoring</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {state.bluetooth?.connected ? 'ESP32 BLE Connected' : 'ESP32 BLE Disconnected'}
              </div>
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: 'var(--lime)', whiteSpace: 'nowrap' }}>
            View Sensors <ChevronRight size={16} />
          </span>
        </button>

        <button
          type="button"
          className="card"
          onClick={() => navigate('/environment')}
          style={{
            marginTop: 10,
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            textAlign: 'left',
            cursor: 'pointer',
            color: 'var(--text)',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="st-ico"><Radio size={18} /></span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>Environmental Awareness</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                State: {state.bluetooth?.paired ? 'MONITORING' : 'UNKNOWN (Offline)'}
              </div>
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: 'var(--lime)', whiteSpace: 'nowrap' }}>
            View Env <ChevronRight size={16} />
          </span>
        </button>

        <button
          type="button"
          className="card"
          onClick={() => navigate('/alerts')}
          style={{
            marginTop: 10,
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            textAlign: 'left',
            cursor: 'pointer',
            color: 'var(--text)',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="st-ico"><Bell size={18} /></span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>Alert Status</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                NO ACTIVE ALERT • Buzzer/Vib/LED: IDLE
              </div>
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: 'var(--lime)', whiteSpace: 'nowrap' }}>
            View Alerts <ChevronRight size={16} />
          </span>
        </button>

        <div className="stack" style={{ marginTop: 16 }}>
          <button className="btn btn-primary" onClick={() => navigate('/trigger/bluetooth')}>
            <BtIcon size={18} /> {state.bluetooth?.paired ? `ESP32 Connected (${state.bluetooth.deviceName || 'Navicane-Cane'})` : 'Connect ESP32 (Bluetooth)'}
          </button>
          <button className="btn btn-secondary" onClick={() => navigate('/countdown', { mode: 'test' })}>
            Test system
          </button>
          <button className="btn btn-ghost" onClick={() => navigate('/dashboard')}>
            Open Live Backend Console
          </button>
        </div>
      </div>
      <TabBar active="home" />
    </>
  )
}

function StatusTile({ ok, icon, label, value, onClick }) {
  return (
    <div
      className="status-tile"
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } : undefined}
      style={onClick ? { cursor: 'pointer' } : undefined}
    >
      <span className="st-ico">{icon}</span>
      <div className="st-main">
        <div className="st-label">{label}</div>
        <div className="st-val">
          <span className={`dotmark ${ok ? 'ok' : 'warn'}`} />
          {value}
        </div>
      </div>
    </div>
  )
}
