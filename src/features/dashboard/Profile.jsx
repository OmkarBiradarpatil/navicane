import { useEffect, useState } from 'react'
import { LogOut, AlertTriangle, User as UserIcon } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import { logoutSession } from '../../services/authService.js'
import { useStore } from '../../store/store.jsx'
import DashboardNav from './DashboardNav.jsx'

export default function Profile() {
  const { navigate } = useRouter()
  const { auth, signOut } = useStore()
  const [me, setMe] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    navicaneApi.getMe().then(setMe).catch((err) => setError(err.message))
  }, [])

  async function handleSignOut() {
    await logoutSession(auth)
    signOut()
    navigate('/welcome')
  }

  const profile = me || auth?.user

  return (
    <>
      <AppHeader title="My Profile" backTo="/dashboard" />
      <DashboardNav active="profile" />
      <div className="screen" style={{ paddingTop: 12 }}>
        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}

        {profile ? (
          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div className="avatar"><UserIcon size={20} /></div>
              <div>
                <div style={{ fontWeight: 700 }}>{profile.full_name || profile.name || profile.email}</div>
                <div className="hint" style={{ margin: 0 }}>{profile.email}</div>
              </div>
            </div>
            <div className="kv"><span className="k">Role</span><span className="v" style={{ textTransform: 'capitalize' }}>{profile.role}</span></div>
            <div className="kv">
              <span className="k">Account status</span>
              <span className="v"><Pill tone="ok">{profile.account_status || 'active'}</Pill></span>
            </div>
          </div>
        ) : (
          <div className="empty">Not signed in.</div>
        )}

        <div className="stack">
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/settings')}>
            App Settings &amp; Diagnostics
          </button>
          <button type="button" className="btn btn-danger" onClick={handleSignOut}>
            <LogOut size={18} /> Sign Out
          </button>
        </div>
      </div>
    </>
  )
}
