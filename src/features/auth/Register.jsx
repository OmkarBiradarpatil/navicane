import { useState } from 'react'
import { User, Users, Mail, Lock, Eye, EyeOff, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { AppHeader } from '../../components/ui/ui.jsx'
import { registerAccount } from '../../services/authService.js'

export default function Register() {
  const { navigate, params } = useRouter()
  const { state, setAuth } = useStore()

  const [role, setRole] = useState(params.role === 'caregiver' ? 'caregiver' : 'user')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setNotice('')
    const trimmedEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }

    setLoading(true)
    try {
      const res = await registerAccount({ email: trimmedEmail, password, role, name: name.trim() })
      if (res.needsEmailConfirmation) {
        setNotice('Account created. Check your email to confirm your address before signing in.')
        return
      }
      setAuth({ token: res.token, refresh_token: res.refresh_token || '', user: res.user })
      if (res.user.role === 'caregiver') {
        navigate('/caregiver')
      } else {
        navigate(state.onboarded ? '/home' : '/onboarding')
      }
    } catch (err) {
      setError(err.message || 'Registration failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-subpage">
      <AppHeader title="Create Account" />
      <div className="screen" style={{ paddingTop: 4 }}>
        <p className="lead">Join Navicane as a cane user or trusted caregiver.</p>

        <div className="auth-card auth-card--sub">
          <div className="role-toggle" role="tablist" aria-label="Account type">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'user'}
              className={`role-tab ${role === 'user' ? 'is-active' : ''}`}
              onClick={() => setRole('user')}
            >
              <User size={17} />
              <span>User</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'caregiver'}
              className={`role-tab ${role === 'caregiver' ? 'is-active' : ''}`}
              onClick={() => setRole('caregiver')}
            >
              <Users size={17} />
              <span>Caregiver</span>
            </button>
          </div>

          {error && (
            <div className="auth-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="banner banner--ok" style={{ marginBottom: 14 }}>
              <CheckCircle2 size={18} />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="auth-form">
            <div className="auth-input-wrap">
              <User size={17} className="auth-input-ico" aria-hidden="true" />
              <input
                type="text"
                className="auth-input"
                placeholder="Full name (optional)"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                aria-label="Full name"
              />
            </div>

            <div className="auth-input-wrap">
              <Mail size={17} className="auth-input-ico" aria-hidden="true" />
              <input
                type="email"
                className="auth-input"
                placeholder="Email address"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                aria-label="Email address"
              />
            </div>

            <div className="auth-input-wrap">
              <Lock size={17} className="auth-input-ico" aria-hidden="true" />
              <input
                type={showPassword ? 'text' : 'password'}
                className="auth-input auth-input--pw"
                placeholder="Password (min. 8 characters)"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                aria-label="Password"
              />
              <button
                type="button"
                className="auth-pw-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <button type="submit" className="auth-lime-btn" style={{ marginTop: 8 }} disabled={loading}>
              <span>{loading ? 'CREATING ACCOUNT…' : 'CREATE ACCOUNT'}</span>
              {loading ? <span className="spinner auth-btn-spinner" /> : <ArrowRight size={19} strokeWidth={2.4} />}
            </button>
          </form>

          <div className="auth-footer-row" style={{ marginTop: 18 }}>
            <span>Already have an account?</span>
            <button type="button" className="auth-text-link" onClick={() => navigate('/welcome')}>
              Sign in
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
