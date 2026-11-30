import { ShieldCheck, Wifi, History, Users, Settings as SettingsIcon, LogOut } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { AppHeader, Banner } from '../../components/ui/ui.jsx'

export default function CaregiverDashboard() {
  const { navigate } = useRouter()
  const { state, auth, signOut } = useStore()

  return (
    <>
      <AppHeader
        showBack={false}
        right={
          <button
            className="icon-btn"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => { signOut(); navigate('/welcome') }}
          >
            <LogOut size={18} />
          </button>
        }
      />
      <div className="screen" style={{ paddingTop: 4 }}>
        <div className="home-status ready" style={{ marginBottom: 14 }}>
          <span className="ico"><ShieldCheck size={19} /></span>
          Caregiver Console
        </div>

        <Banner tone="info" icon={<Users size={18} />}>
          Signed in as <strong>{auth?.user?.email || 'Caregiver'}</strong>. Monitor incoming Navicane SOS triggers and emergency history.
        </Banner>

        <div className="stack" style={{ marginTop: 8 }}>
          <button className="choice" onClick={() => navigate('/trigger/webhook')}>
            <span className="ch-ico"><Wifi size={22} /></span>
            <span className="ch-main">
              <span className="ch-title">Live Relay Listener</span>
              <span className="ch-sub">
                {state.webhook.verified ? 'Connected to Wi-Fi relay' : 'Connect to a Navicane relay URL'}
              </span>
            </span>
          </button>

          <button className="choice" onClick={() => navigate('/history')}>
            <span className="ch-ico"><History size={22} /></span>
            <span className="ch-main">
              <span className="ch-title">Alert History</span>
              <span className="ch-sub">{state.history.length} recorded events</span>
            </span>
          </button>

          <button className="choice" onClick={() => navigate('/contacts')}>
            <span className="ch-ico"><Users size={22} /></span>
            <span className="ch-main">
              <span className="ch-title">Emergency Contacts</span>
              <span className="ch-sub">{state.contacts.length} trusted contacts</span>
            </span>
          </button>

          <button className="choice" onClick={() => navigate('/settings')}>
            <span className="ch-ico"><SettingsIcon size={22} /></span>
            <span className="ch-main">
              <span className="ch-title">Settings</span>
              <span className="ch-sub">Appearance, alerts &amp; account</span>
            </span>
          </button>
        </div>
      </div>
    </>
  )
}
