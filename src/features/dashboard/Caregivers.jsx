import { useCallback, useEffect, useState } from 'react'
import { Users, UserPlus, Link2, Unlink, Trash2, AlertTriangle, CheckCircle2, Copy, Check } from 'lucide-react'
import { AppHeader, Banner, Pill } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'
import DashboardNav from './DashboardNav.jsx'

export default function Caregivers() {
  const [caregivers, setCaregivers] = useState([])
  const [invitations, setInvitations] = useState({ sent: [], received: [] })
  const [tgMeta, setTgMeta] = useState(null)
  const [tgName, setTgName] = useState('')
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [linkResult, setLinkResult] = useState(null)
  const [copied, setCopied] = useState(false)
  const [confirmRevokeId, setConfirmRevokeId] = useState(null)

  const load = useCallback(async () => {
    try {
      const [cgRes, invRes, tgRes] = await Promise.all([
        navicaneApi.listCaregivers(),
        navicaneApi.listPendingInvitations(),
        navicaneApi.getTelegramStatus(),
      ])
      setCaregivers(cgRes.caregivers || [])
      setInvitations(invRes || { sent: [], received: [] })
      setTgMeta(tgRes)
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to load caregiver data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function handleInvite(e) {
    e.preventDefault()
    if (!email.trim()) return
    setError('')
    try {
      await navicaneApi.inviteCaregiver(email.trim())
      setEmail('')
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleAccept(id) {
    setError('')
    try {
      await navicaneApi.acceptInvitation(id)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleStartTelegramLink(relationshipId) {
    setError('')
    try {
      const res = await navicaneApi.startTelegramLink(relationshipId)
      setLinkResult(res)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleDirectTelegramLink(e) {
    e.preventDefault()
    setError('')
    try {
      const label = tgName.trim() || 'Telegram Caregiver'
      const res = await navicaneApi.startDirectTelegramLink(label)
      setTgName('')
      setLinkResult(res)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleUnlinkTelegram(relationshipId) {
    setError('')
    try {
      await navicaneApi.unlinkTelegram(relationshipId)
      setLinkResult(null)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleRevoke(relationshipId) {
    setError('')
    try {
      await navicaneApi.revokeCaregiver(relationshipId)
      setConfirmRevokeId(null)
      setLinkResult(null)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  async function copyCode(text) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  return (
    <>
      <AppHeader title="Caregivers & Telegram" backTo="/dashboard" />
      <DashboardNav active="caregivers" />
      <div className="screen" style={{ paddingTop: 12 }}>
        <p className="lead">
          Active caregivers can view authorized SOS alerts and stop location sharing. Telegram linking uses single-use backend codes.
        </p>

        {error && <Banner tone="warn" icon={<AlertTriangle size={18} />}>{error}</Banner>}

        {tgMeta && !tgMeta.configured && (
          <Banner tone="info" icon={<Link2 size={18} />}>
            Telegram Bot delivery is currently <strong>not configured</strong> on the server. Linking codes can still be generated and tested against `/api/v1/telegram/webhook`.
          </Banner>
        )}

        {linkResult && (
          <div className="card" style={{ marginBottom: 16, borderColor: 'var(--primary)' }} role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
              <CheckCircle2 size={18} color="var(--success)" /> One-Time Telegram Linking Code
            </div>
            <div className="hint" style={{ marginTop: 0 }}>
              Expires: {new Date(linkResult.expires_at).toLocaleString()}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
              <code style={{ fontSize: 13, padding: '6px 10px' }}>/start {linkResult.linking_code}</code>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: 'auto', minHeight: 38, padding: '0 12px', fontSize: 13 }}
                onClick={() => copyCode(`/start ${linkResult.linking_code}`)}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            {linkResult.deep_link && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <code style={{ fontSize: 12, padding: '6px 10px', wordBreak: 'break-all' }}>{linkResult.deep_link}</code>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: 'auto', minHeight: 38, padding: '0 12px', fontSize: 13 }}
                    onClick={() => copyCode(linkResult.deep_link)}
                  >
                    <Copy size={15} /> Copy Bot Link
                  </button>
                </div>
                <a href={linkResult.deep_link} target="_blank" rel="noreferrer" className="btn btn-primary">
                  Open @NavicaneCareBot in Telegram
                </a>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleDirectTelegramLink} className="card" style={{ marginBottom: 16 }}>
          <div className="section-label" style={{ marginTop: 0 }}>Connect Caregiver via Telegram Bot (No Email Needed)</div>
          <p className="hint" style={{ marginTop: 0 }}>
            Generate a direct one-time @NavicaneCareBot link to paste into your caregiver&apos;s Telegram app. Connects one device only.
          </p>
          <div className="field">
            <label htmlFor="cg-tg-name">Caregiver name (optional)</label>
            <input
              id="cg-tg-name"
              type="text"
              className="input"
              value={tgName}
              onChange={(e) => setTgName(e.target.value)}
              placeholder="e.g. Mom, Brother, Caregiver"
            />
          </div>
          <button type="submit" className="btn btn-primary">
            <Link2 size={18} /> Generate NavicaneCareBot Link
          </button>
        </form>

        <form onSubmit={handleInvite} className="card" style={{ marginBottom: 16 }}>
          <div className="section-label" style={{ marginTop: 0 }}>Invite Caregiver</div>
          <div className="field">
            <label htmlFor="cg-inv-email">Caregiver account email</label>
            <input
              id="cg-inv-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="caregiver@example.com"
              required
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={!email.trim()}>
            <UserPlus size={18} /> Send invitation
          </button>
        </form>

        {invitations.received.length > 0 && (
          <>
            <div className="section-label">Received Invitations</div>
            <div className="list" style={{ marginBottom: 16 }}>
              {invitations.received.map((inv) => (
                <div key={inv.id} className="row">
                  <div className="row-main">
                    <div className="row-title">{inv.from_name || inv.from_email}</div>
                    <div className="row-sub">Status: {inv.status} · Expires {new Date(inv.expires_at).toLocaleString()}</div>
                  </div>
                  <button type="button" className="btn btn-primary" style={{ width: 'auto', minHeight: 40 }} onClick={() => handleAccept(inv.id)}>
                    Accept
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {invitations.sent.length > 0 && (
          <>
            <div className="section-label">Pending Sent Invitations</div>
            <div className="list" style={{ marginBottom: 16 }}>
              {invitations.sent.map((inv) => (
                <div key={inv.id} className="row">
                  <div className="row-main">
                    <div className="row-title">{inv.caregiver_email}</div>
                    <div className="row-sub">Expires {new Date(inv.expires_at).toLocaleString()}</div>
                  </div>
                  <Pill tone="warn">{inv.status}</Pill>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="section-label">Active Caregivers</div>
        {loading ? (
          <div className="empty" role="status"><span className="spinner" /></div>
        ) : caregivers.length === 0 ? (
          <div className="empty">
            <div className="empty-ico"><Users size={26} /></div>
            <div className="empty-title">No active caregivers</div>
            <div>An invitation grants access only after the caregiver accepts it.</div>
          </div>
        ) : (
          <div className="list">
            {caregivers.map((cg) => (
              <div key={cg.link_id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{cg.full_name || cg.email}</div>
                    <div className="hint" style={{ margin: 0 }}>{cg.email}</div>
                  </div>
                  <Pill tone={cg.telegram_status === 'LINKED' ? 'ok' : cg.telegram_status === 'LINK_PENDING' ? 'warn' : 'default'}>
                    {cg.telegram_status}
                  </Pill>
                </div>
                {cg.telegram_username && (
                  <div className="hint">Linked Telegram: @{cg.telegram_username}</div>
                )}

                <div className="btn-row" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 42, fontSize: 14 }}
                    onClick={() => handleStartTelegramLink(cg.link_id)}
                  >
                    <Link2 size={16} /> {cg.telegram_status === 'LINKED' ? 'Relink Telegram' : 'Link Telegram'}
                  </button>
                  {cg.telegram_status === 'LINKED' && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: 42, fontSize: 14 }}
                      onClick={() => handleUnlinkTelegram(cg.link_id)}
                    >
                      <Unlink size={16} /> Unlink
                    </button>
                  )}
                </div>

                {confirmRevokeId === cg.link_id ? (
                  <div style={{ marginTop: 10, padding: 10, borderRadius: 12, background: 'var(--danger-soft)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      Revoke caregiver access and unlink Telegram immediately?
                    </div>
                    <div className="btn-row">
                      <button type="button" className="btn btn-secondary" style={{ minHeight: 38 }} onClick={() => setConfirmRevokeId(null)}>
                        Cancel
                      </button>
                      <button type="button" className="btn btn-danger" style={{ minHeight: 38 }} onClick={() => handleRevoke(cg.link_id)}>
                        Confirm Revoke
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ marginTop: 8, minHeight: 38, color: 'var(--danger)', fontSize: 14 }}
                    onClick={() => setConfirmRevokeId(cg.link_id)}
                  >
                    <Trash2 size={15} /> Revoke Caregiver Access
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
