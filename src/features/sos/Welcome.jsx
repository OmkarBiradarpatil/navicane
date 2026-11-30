import { useEffect, useState } from 'react'
import { User, Users, Mail, Lock, Eye, EyeOff, ArrowRight, AlertCircle, Headphones, X, Check, Copy, ShieldCheck } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { signIn, startGoogleSignIn, demoSignIn } from '../../services/authService.js'

export default function Welcome() {
  const { navigate } = useRouter()
  const { state, setAuth, seedDemo } = useStore()

  const [role, setRole] = useState('user') // 'user' | 'caregiver'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [supportOpen, setSupportOpen] = useState(false)
  const [copiedDiag, setCopiedDiag] = useState(false)

  useEffect(() => {
    if (!supportOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setSupportOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [supportOpen])

  async function copyDiagnostics() {
    const diag = [
      'Navicane v1.0.0',
      `Online: ${navigator.onLine}`,
      `Web Bluetooth: ${'bluetooth' in navigator}`,
      `Geolocation: ${'geolocation' in navigator}`,
      `ServiceWorker: ${'serviceWorker' in navigator}`,
    ].join('\n')
    try {
      await navigator.clipboard.writeText(diag)
      setCopiedDiag(true)
      setTimeout(() => setCopiedDiag(false), 2000)
    } catch {}
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    const trimmedEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.')
      return
    }
    if (!password) {
      setError('Please enter your password.')
      return
    }

    setLoading(true)
    try {
      const session = await signIn({ email: trimmedEmail, password, role })
      setAuth({ token: session.token, refresh_token: session.refresh_token || '', user: session.user })
      if (session.user.role === 'caregiver') {
        navigate('/caregiver')
      } else {
        navigate(state.onboarded ? '/home' : '/onboarding')
      }
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  function handleGoogle() {
    setError('')
    try {
      startGoogleSignIn({ role })
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDemoLogin() {
    setLoading(true)
    setError('')
    try {
      const session = await demoSignIn({ role })
      setAuth({ token: session.token, refresh_token: session.refresh_token || '', user: session.user })
      seedDemo()
      setSupportOpen(false)
      navigate(role === 'caregiver' ? '/caregiver' : '/home')
    } catch (err) {
      setError(err.message || 'Demo login failed. Make sure the backend server is running.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="welcome-shell">
      <header className="landing-topbar">
        <img
          src="./brand/navicane-logo.png"
          alt="NAVICANE — Assistive Mobility Platform"
          className="landing-logo-img"
          loading="eager"
          decoding="async"
        />
        <button
          type="button"
          className="support-pill"
          onClick={() => setSupportOpen(true)}
          aria-label="Open Navicane Support"
        >
          <Headphones size={15} strokeWidth={2.2} />
          <span>Support</span>
        </button>
      </header>

      {/* Upper Visual Hero: uses the exact supplied Navicane artwork, cropped cleanly below the topbar and above the embedded auth panel */}
      <div className="hero-crop-frame" aria-label="Navicane Assistive Mobility Platform">
        <img
          src="./brand/navicane-hero.png"
          alt="Navicane Smart Assistive Cane — See Beyond. Move Without Limits."
          className="hero-crop-img"
          loading="eager"
          decoding="async"
        />
        <div className="hero-fade-bridge" aria-hidden="true" />
      </div>

      {/* Lower Functional Authentication Card */}
      <main className="auth-stage">
        <section className="auth-card" aria-label="Sign in to Navicane">
          {/* Account Type Selector */}
          <div className="role-toggle" role="tablist" aria-label="Account type">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'user'}
              className={`role-tab ${role === 'user' ? 'is-active' : ''}`}
              onClick={() => { setRole('user'); setError('') }}
            >
              <User size={17} strokeWidth={2.2} />
              <span>User</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'caregiver'}
              className={`role-tab ${role === 'caregiver' ? 'is-active' : ''}`}
              onClick={() => { setRole('caregiver'); setError('') }}
            >
              <Users size={17} strokeWidth={2.2} />
              <span>Caregiver</span>
            </button>
          </div>

          {error && (
            <div className="auth-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="auth-form">
            <div className="auth-input-wrap">
              <Mail size={17} className="auth-input-ico" aria-hidden="true" />
              <input
                id="login-email"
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
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                className="auth-input auth-input--pw"
                placeholder="Password"
                autoComplete="current-password"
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

            <div className="auth-forgot-row">
              <button
                type="button"
                className="auth-text-link"
                onClick={() => navigate('/auth/forgot-password')}
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              className="auth-lime-btn"
              disabled={loading}
            >
              <span>{loading ? 'SIGNING IN…' : 'SIGN IN'}</span>
              {loading ? <span className="spinner auth-btn-spinner" /> : <ArrowRight size={19} strokeWidth={2.4} />}
            </button>
          </form>

          <div className="auth-or">
            <span>OR</span>
          </div>

          <button
            type="button"
            className="auth-google-btn"
            onClick={handleGoogle}
            disabled={loading}
          >
            <GoogleMark />
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            className="auth-google-btn"
            style={{ marginTop: 10, border: '1px solid #10b981', color: '#10b981', background: 'rgba(16, 185, 129, 0.08)' }}
            onClick={handleDemoLogin}
            disabled={loading}
          >
            <ShieldCheck size={18} />
            <span>Shared Team Demo ({role === 'caregiver' ? 'Caregiver' : 'Cane User'})</span>
          </button>

          <div className="auth-footer-row">
            <span>Don&apos;t have an account?</span>
            <button
              type="button"
              className="auth-create-pill"
              onClick={() => navigate('/auth/register', { role })}
            >
              <span>Create Account</span>
              <ArrowRight size={14} strokeWidth={2.4} />
            </button>
          </div>
        </section>
      </main>

      {supportOpen && (
        <div
          className="support-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-title"
          onClick={(e) => { if (e.target === e.currentTarget) setSupportOpen(false) }}
        >
          <div className="support-sheet">
            <div className="support-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Headphones size={18} />
                <h2 id="support-title" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Navicane Support</h2>
              </div>
              <button
                type="button"
                className="support-close"
                onClick={() => setSupportOpen(false)}
                aria-label="Close support"
              >
                <X size={18} />
              </button>
            </div>

            <div className="support-list">
              <div className="support-item">
                <strong>Smart Cane Pairing (BLE &amp; Wi-Fi)</strong>
                <span>Sign in as a User, then open Trigger → Bluetooth button or Webhook / Wi-Fi to link your ESP32 cane.</span>
              </div>
              <div className="support-item">
                <strong>Caregiver Monitoring</strong>
                <span>Select the Caregiver tab and sign in to access the Caregiver Console and live relay alerts.</span>
              </div>
              <div className="support-item">
                <strong>Emergency SOS</strong>
                <span>In an active emergency, dial your local emergency services immediately.</span>
              </div>
            </div>

            <div className="support-actions">
              <button
                type="button"
                className="auth-lime-btn"
                style={{ height: 44, fontSize: 14 }}
                onClick={handleDemoLogin}
              >
                <ShieldCheck size={17} />
                <span>Try Safe Demo Mode</span>
              </button>
              <button
                type="button"
                className="auth-google-btn"
                style={{ height: 42, fontSize: 13.5 }}
                onClick={copyDiagnostics}
              >
                {copiedDiag ? <Check size={16} /> : <Copy size={16} />}
                <span>{copiedDiag ? 'Diagnostics copied' : 'Copy system diagnostics'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z" />
      <path fill="#34A853" d="M3.7 7.3l3.2 2.3C7.7 7.6 9.7 6.1 12 6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5c-3.7 0-6.9 2.1-8.3 4.8z" />
      <path fill="#FBBC05" d="M12 21.5c2.5 0 4.6-.8 6.2-2.3l-2.9-2.4c-.8.6-1.9 1-3.3 1-3.8 0-5.1-2.5-5.4-3.8l-3.2 2.5c1.5 2.9 4.5 5 8.6 5z" />
      <path fill="#4285F4" d="M21.1 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.4-1.1 2.4-2.1 3.1l2.9 2.4c1.7-1.6 2.9-4 2.9-7.8z" />
    </svg>
  )
}
