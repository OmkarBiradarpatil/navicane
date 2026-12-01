import { useCallback, useEffect, useState } from 'react'
import {
  Plus,
  Trash2,
  Users,
  Link2,
  Unlink,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  Clock,
  CheckCircle2,
} from 'lucide-react'
import { useRouter } from '../../app/router.jsx'
import { useStore } from '../../store/store.jsx'
import { AppHeader, Banner, Pill, TabBar, initials } from '../../components/ui/ui.jsx'
import { navicaneApi } from '../../services/apiClient.js'

function fmtTs(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString()
}

export default function Contacts() {
  const { navigate } = useRouter()
  const { auth } = useStore()

  const [caregivers, setCaregivers] = useState([])
  const [invitations, setInvitations] = useState({ sent: [], received: [] })
  const [tgMeta, setTgMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [linkResult, setLinkResult] = useState(null)
  const [copiedId, setCopiedId] = useState('')
  const [confirmRevokeCg, setConfirmRevokeCg] = useState(null)
  const [confirmRevokeInv, setConfirmRevokeInv] = useState(null)

  const load = useCallback(async () => {
    if (!auth?.token) {
      setLoading(false)
      return
    }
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
      setError(err.message || 'Unable to load caregiver contacts from backend.')
    } finally {
      setLoading(false)
    }
  }, [auth?.token])

  useEffect(() => {
    load()
  }, [load])

  async function handleStartTelegramLink(relationshipId) {
    setError('')
    setBusyId(relationshipId)
    try {
      const res = await navicaneApi.startTelegramLink(relationshipId)
      setLinkResult(res)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to generate Telegram linking link.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleUnlinkTelegram(relationshipId) {
    setError('')
    setBusyId(relationshipId)
    try {
      await navicaneApi.unlinkTelegram(relationshipId)
      if (linkResult?.relationship_id === relationshipId) setLinkResult(null)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to unlink Telegram.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRevokeCaregiver(relationshipId) {
    setError('')
    setBusyId(relationshipId)
    try {
      await navicaneApi.revokeCaregiver(relationshipId)
      setConfirmRevokeCg(null)
      if (linkResult?.relationship_id === relationshipId) setLinkResult(null)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to revoke caregiver.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRevokeInvitation(invitationId) {
    setError('')
    setBusyId(invitationId)
    try {
      await navicaneApi.revokeInvitation(invitationId)
      setConfirmRevokeInv(null)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to revoke invitation.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleAcceptInvitation(invitationId) {
    setError('')
    setBusyId(invitationId)
    try {
      await navicaneApi.acceptInvitation(invitationId)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to accept invitation.')
    } finally {
      setBusyId(null)
    }
  }

  async function copyText(text, key) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(key)
      setTimeout(() => setCopiedId(''), 2000)
    } catch {}
  }

  const pendingSent = (invitations.sent || []).filter((i) => i.status === 'pending' || i.status === 'expired')
  const pendingReceived = (invitations.received || []).filter((i) => i.status === 'pending')

  return (
    <>
      <AppHeader
        title="Contacts"
        backTo="/home"
        right={
          auth?.token ? (
            <button type="button" className="icon-btn" aria-label="Refresh caregivers" onClick={load}>
              <RefreshCw size={18} />
            </button>
          ) : null
        }
      />
      <div className="screen" style={{ paddingTop: 4 }}>
        <p className="lead">
          Authorized caregivers who receive your emergency SOS alerts and location updates via Telegram.
        </p>

        {error && (
          <Banner tone="danger" icon={<AlertTriangle size={18} />}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
              <span>{error}</span>
              <button type="button" className="btn btn-secondary" style={{ width: 'auto', minHeight: 32, padding: '4px 10px', fontSize: 12 }} onClick={load}>
                Retry
              </button>
            </div>
          </Banner>
        )}

        {!auth?.token ? (
          <div className="empty">
            <div className="empty-ico"><Users size={28} /></div>
            <div className="empty-title">Sign in required</div>
            <div>Sign in or use Shared Team Demo to manage authorized caregivers and Telegram linking.</div>
            <button type="button" className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => navigate('/')}>
              Go to Sign In
            </button>
          </div>
        ) : loading ? (
          <div className="empty" role="status">
            <span className="spinner" />
            <div>Loading authorized caregivers…</div>
          </div>
        ) : (
          <>
            {linkResult && (
              <Banner tone="info" icon={<Link2 size={18} />}>
                <div style={{ width: '100%' }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>
                    Telegram Link Ready ({tgMeta?.bot_username ? `@${tgMeta.bot_username}` : '@NavicaneCareBot'})
                  </div>
                  <div style={{ fontSize: 12.5, marginBottom: 8 }}>
                    Open this single-use link in Telegram and press <strong>Start</strong>. Expires: {fmtTs(linkResult.expires_at)}.
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {linkResult.deep_link && (
                      <>
                        <a
                          href={linkResult.deep_link}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-primary"
                          style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13, textDecoration: 'none' }}
                        >
                          <ExternalLink size={14} /> Open Telegram
                        </a>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                          onClick={() => copyText(linkResult.deep_link, 'tg-link')}
                        >
                          {copiedId === 'tg-link' ? <Check size={14} /> : <Copy size={14} />}
                          {copiedId === 'tg-link' ? 'Copied' : 'Copy link'}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                      onClick={load}
                    >
                      <RefreshCw size={14} /> Refresh status
                    </button>
                  </div>
                </div>
              </Banner>
            )}

            {/* Active Caregivers */}
            {caregivers.length === 0 && pendingSent.length === 0 && pendingReceived.length === 0 ? (
              <div className="empty">
                <div className="empty-ico"><Users size={28} /></div>
                <div className="empty-title">No caregivers yet</div>
                <div>
                  Invite a trusted person first. Once they accept, you can link their Telegram account for real SOS alerts.
                </div>
              </div>
            ) : (
              <>
                {caregivers.length > 0 && (
                  <div className="list" style={{ marginBottom: 14 }}>
                    {caregivers.map((cg) => {
                      const isLinked = cg.telegram_status === 'LINKED'
                      const isPending = cg.telegram_status === 'LINK_PENDING'
                      const isConfirming = confirmRevokeCg === cg.link_id
                      const isBusy = busyId === cg.link_id

                      return (
                        <div key={cg.link_id} className="card" style={{ padding: 14 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div className="avatar">{initials(cg.full_name || cg.email)}</div>
                            <div className="row-main" style={{ minWidth: 0 }}>
                              <div className="row-title">{cg.full_name || cg.email}</div>
                              <div className="row-sub" style={{ overflowWrap: 'anywhere' }}>{cg.email}</div>
                            </div>
                            <Pill tone={isLinked ? 'ok' : isPending ? 'warn' : 'muted'}>
                              {isLinked ? 'TELEGRAM LINKED' : isPending ? 'LINK PENDING' : 'NOT LINKED'}
                            </Pill>
                          </div>

                          <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                            {isLinked ? (
                              <>
                                <CheckCircle2 size={14} color="var(--ok)" />
                                <span>
                                  Linked to {cg.telegram_username ? `@${cg.telegram_username}` : 'Telegram chat'} — ready to receive SOS alerts.
                                </span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle size={14} />
                                <span>
                                  {isPending
                                    ? 'Waiting for caregiver to press Start in @NavicaneCareBot.'
                                    : 'Telegram not linked yet. Generate a single-use link below.'}
                                </span>
                              </>
                            )}
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                            {!isLinked ? (
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                                disabled={isBusy}
                                onClick={() => handleStartTelegramLink(cg.link_id)}
                              >
                                <Link2 size={14} /> {isPending ? 'Regenerate Telegram link' : 'Link Telegram'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                                disabled={isBusy}
                                onClick={() => handleUnlinkTelegram(cg.link_id)}
                              >
                                <Unlink size={14} /> Unlink Telegram
                              </button>
                            )}

                            {!isConfirming ? (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                                disabled={isBusy}
                                onClick={() => setConfirmRevokeCg(cg.link_id)}
                              >
                                <Trash2 size={14} /> Revoke
                              </button>
                            ) : (
                              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <button
                                  type="button"
                                  className="btn btn-danger"
                                  style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                                  disabled={isBusy}
                                  onClick={() => handleRevokeCaregiver(cg.link_id)}
                                >
                                  Confirm revoke
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ width: 'auto', minHeight: 36, padding: '6px 12px', fontSize: 13 }}
                                  onClick={() => setConfirmRevokeCg(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Pending Sent Invitations */}
                {pendingSent.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <div className="section-label" style={{ marginBottom: 8 }}>Pending Invitations</div>
                    <div className="list">
                      {pendingSent.map((inv) => {
                        const isConfirming = confirmRevokeInv === inv.id
                        return (
                          <div key={inv.id} className="card" style={{ padding: 12 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <div>
                                <div style={{ fontWeight: 700, fontSize: 14 }}>{inv.caregiver_email}</div>
                                <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                                  <Clock size={12} /> Expires {fmtTs(inv.expires_at)}
                                </div>
                              </div>
                              <Pill tone={inv.status === 'expired' ? 'danger' : 'warn'}>
                                {inv.status.toUpperCase()}
                              </Pill>
                            </div>
                            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                              {!isConfirming ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ width: 'auto', minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                                  disabled={busyId === inv.id}
                                  onClick={() => setConfirmRevokeInv(inv.id)}
                                >
                                  <Trash2 size={13} /> Revoke invitation
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-danger"
                                    style={{ width: 'auto', minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                                    disabled={busyId === inv.id}
                                    onClick={() => handleRevokeInvitation(inv.id)}
                                  >
                                    Confirm revoke
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ width: 'auto', minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                                    onClick={() => setConfirmRevokeInv(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Pending Received Invitations */}
                {pendingReceived.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <div className="section-label" style={{ marginBottom: 8 }}>Invitations For You</div>
                    <div className="list">
                      {pendingReceived.map((inv) => (
                        <div key={inv.id} className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>{inv.from_name || inv.from_email}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Invited you to be their caregiver</div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ width: 'auto', minHeight: 36, padding: '6px 14px', fontSize: 13 }}
                            disabled={busyId === inv.id}
                            onClick={() => handleAcceptInvitation(inv.id)}
                          >
                            Accept
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="mt-auto" style={{ paddingTop: 16 }}>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/contacts/new')}>
                <Plus size={18} /> Add contact
              </button>
            </div>
          </>
        )}
      </div>
      <TabBar active="contacts" />
    </>
  )
}
