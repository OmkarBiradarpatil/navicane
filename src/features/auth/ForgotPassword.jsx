import { useState } from 'react'
import { Mail, KeyRound, Lock, Eye, EyeOff, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { AppHeader } from '../../components/ui/ui.jsx'
import { requestPasswordRecovery, resetPassword, isSupabaseConfigured } from '../../services/authService.js'

export default function ForgotPassword() {
  const { navigate } = useRouter()
  const [step, setStep] = useState('request') // 'request' | 'reset'
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function handleRequest(e) {
    e.preventDefault()
    setError('')
    setMessage('')
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.')
      return
    }
    setLoading(true)
    try {
      const res = await requestPasswordRecovery({ email: trimmed })
      setMessage(res.message || 'Recovery instructions sent.')
      if (!isSupabaseConfigured()) setStep('reset')
    } catch (err) {
      setError(err.message || 'Unable to send recovery request.')
    } finally {
      setLoading(false)
    }
  }

  async function handleReset(e) {
    e.preventDefault()
    setError('')
    setMessage('')
    if (!code.trim() || newPassword.length < 8) {
      setError('Enter the recovery code and a new password (min. 8 characters).')
      return
    }
    setLoading(true)
    try {
      const res = await resetPassword({ email: email.trim(), code: code.trim(), newPassword })
      setMessage(res.message || 'Password updated.')
      setTimeout(() => navigate('/welcome'), 1000)
    } catch (err) {
      setError(err.message || 'Could not reset password.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-subpage">
      <AppHeader title="Recover Password" />
      <div className="screen" style={{ paddingTop: 4 }}>
        <p className="lead">
          {step === 'request'
            ? 'Enter your account email to receive a password recovery code.'
            : 'Enter the recovery code and choose a new password.'}
        </p>

        <div className="auth-card auth-card--sub">
          {error && (
            <div className="auth-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}
          {message && (
            <div className="banner banner--ok" style={{ marginBottom: 14 }}>
              <CheckCircle2 size={18} />
              <span>{message}</span>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequest} noValidate className="auth-form">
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
                />
              </div>
              <button type="submit" className="auth-lime-btn" style={{ marginTop: 8 }} disabled={loading}>
                <span>{loading ? 'SENDING…' : 'SEND RECOVERY CODE'}</span>
                <ArrowRight size={19} strokeWidth={2.4} />
              </button>
            </form>
          ) : (
            <form onSubmit={handleReset} noValidate className="auth-form">
              <div className="auth-input-wrap">
                <KeyRound size={17} className="auth-input-ico" aria-hidden="true" />
                <input
                  type="text"
                  className="auth-input"
                  placeholder="Recovery code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  disabled={loading}
                />
              </div>
              <div className="auth-input-wrap">
                <Lock size={17} className="auth-input-ico" aria-hidden="true" />
                <input
                  type={showPw ? 'text' : 'password'}
                  className="auth-input auth-input--pw"
                  placeholder="New password (min. 8 characters)"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={loading}
                />
                <button
                  type="button"
                  className="auth-pw-toggle"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <button type="submit" className="auth-lime-btn" style={{ marginTop: 8 }} disabled={loading}>
                <span>{loading ? 'UPDATING…' : 'UPDATE PASSWORD'}</span>
                <ArrowRight size={19} strokeWidth={2.4} />
              </button>
            </form>
          )}

          <div className="auth-footer-row" style={{ marginTop: 18 }}>
            <button type="button" className="auth-text-link" onClick={() => navigate('/welcome')}>
              Back to Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
