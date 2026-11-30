import { Lock, RefreshCw, Home, LogIn } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'

export function isAuthErrorMessage(msg) {
  if (!msg) return false
  const lower = String(msg).toLowerCase()
  return (
    lower.includes('authentication required') ||
    lower.includes('unauthorized') ||
    lower.includes('expired') ||
    lower.includes('invalid token') ||
    lower.includes('401')
  )
}

export default function AuthRecoveryCard({ error, onRetry, retrying = false }) {
  const { path, navigate } = useRouter()
  const { setAuth } = useStore()
  const isAuth = isAuthErrorMessage(error)

  const handleSignInAgain = () => {
    try {
      sessionStorage.setItem('navicane.returnTo', path)
    } catch {}
    setAuth(null)
    navigate('/welcome')
  }

  return (
    <div className="card" style={{ borderColor: isAuth ? '#f59e0b' : 'var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <Lock size={18} color={isAuth ? '#fbbf24' : '#f87171'} />
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          {isAuth ? 'Authentication Required' : 'Backend Sync Unavailable'}
        </div>
      </div>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0, marginBottom: 14, lineHeight: 1.5 }}>
        {isAuth
          ? 'Your backend session has expired or you are not signed in to the connected API. Sign in again to restore live caregiver and SOS sync.'
          : (error || 'Unable to reach the NAVICANE backend right now. Your local SOS trigger and BLE monitoring remain available.')}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSignInAgain}
          style={{ flex: 1, minWidth: 130, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <LogIn size={16} /> Sign In Again
        </button>
        {onRetry && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onRetry}
            disabled={retrying}
            style={{ flex: 1, minWidth: 100, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
          >
            <RefreshCw size={15} /> {retrying ? 'Retrying…' : 'Retry'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigate('/home')}
          style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <Home size={16} /> Back to Home
        </button>
      </div>
    </div>
  )
}
