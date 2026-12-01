import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { AppHeader, Banner } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'

export default function ContactForm() {
  const { navigate, back } = useRouter()
  const { auth } = useStore()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [relation, setRelation] = useState('Family')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const trimmedName = name.trim()
  const trimmedEmail = email.trim().toLowerCase()
  const trimmedPhone = phone.trim()

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
  const phoneValid = !trimmedPhone || /^[+\d\s\-()]{7,20}$/.test(trimmedPhone)
  const canSubmit = Boolean(trimmedName && emailValid && phoneValid && !submitting)

  async function save(e) {
    if (e) e.preventDefault()
    if (submitting) return
    setError('')

    if (!trimmedName) {
      setError('Caregiver name is required.')
      return
    }
    if (!emailValid) {
      setError('A valid caregiver email address is required to send an invitation.')
      return
    }
    if (!phoneValid) {
      setError('Please enter a valid phone number or leave it blank.')
      return
    }
    if (!auth?.token) {
      setError('Please sign in first to invite a caregiver.')
      return
    }

    setSubmitting(true)
    try {
      await navicaneApi.inviteCaregiver(trimmedEmail)
      navigate('/contacts')
    } catch (err) {
      setError(err.message || 'Unable to send caregiver invitation.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <AppHeader title="Add caregiver" backTo="/contacts" />
      <form className="screen" style={{ paddingTop: 4 }} onSubmit={save} noValidate>
        <p className="lead">
          Invite someone you trust to become an authorized NAVICANE caregiver. They must accept the invitation before linking Telegram.
        </p>

        {error && (
          <Banner tone="danger" icon={<AlertTriangle size={18} />}>
            {error}
          </Banner>
        )}

        <div className="field">
          <label htmlFor="c-name">Full name</label>
          <input
            id="c-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Caregiver full name"
            disabled={submitting}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="c-email">Email <span className="muted">(required for invitation)</span></label>
          <input
            id="c-email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="caregiver@example.com"
            inputMode="email"
            type="email"
            disabled={submitting}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="c-phone">Phone number <span className="muted">(optional)</span></label>
          <input
            id="c-phone"
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            inputMode="tel"
            disabled={submitting}
          />
        </div>

        <div className="field">
          <label htmlFor="c-rel">Relationship</label>
          <select
            id="c-rel"
            className="input"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            disabled={submitting}
          >
            <option value="Parent">Parent</option>
            <option value="Family">Family</option>
            <option value="Friend">Friend</option>
            <option value="Other">Other</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="c-notes">Note <span className="muted">(optional)</span></label>
          <input
            id="c-notes"
            className="input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Primary emergency contact"
            disabled={submitting}
          />
        </div>

        <div className="mt-auto" style={{ paddingTop: 20 }}>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={back} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
              {submitting ? 'Sending invite…' : 'Send invitation'}
            </button>
          </div>
        </div>
      </form>
    </>
  )
}
