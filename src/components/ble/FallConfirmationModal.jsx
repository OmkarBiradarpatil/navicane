import { useEffect, useState } from 'react'
import { AlertTriangle, Mic, Volume2 } from 'lucide-react'
import { bleConnectionManager } from '../../devices/ble/bleConnectionManager.js'
import { voiceFallController } from '../../services/voiceFallConfirmation.js'

// Passive, screen-reader-compatible status display for sighted helpers.
// Contains ZERO touchscreen buttons: all fall confirmation is hands-free via voice.
export default function FallConfirmationModal() {
  const [pending, setPending] = useState(() => bleConnectionManager.getSnapshot().pendingFallConfirmation)
  const [voice, setVoice] = useState(() => voiceFallController.getSnapshot())
  const [secondsLeft, setSecondsLeft] = useState(20)

  useEffect(() => {
    const u1 = bleConnectionManager.subscribe((snap) => {
      setPending(snap.pendingFallConfirmation || null)
    })
    const u2 = voiceFallController.subscribe(setVoice)
    return () => { u1(); u2() }
  }, [])

  useEffect(() => {
    if (!pending) return
    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((pending.expiresAt - Date.now()) / 1000))
      setSecondsLeft(rem)
    }
    updateTimer()
    const id = setInterval(updateTimer, 250)
    return () => clearInterval(id)
  }, [pending])

  if (!pending) return null

  return (
    <div
      role="status"
      aria-live="assertive"
      aria-label="Hands-free voice fall confirmation active"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(0, 0, 0, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div className="card" style={{ maxWidth: 400, width: '100%', borderColor: '#f59e0b' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <AlertTriangle size={22} color="#f59e0b" />
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Possible fall detected</h2>
        </div>
        <p style={{ fontSize: 14, marginTop: 0, marginBottom: 10 }}>
          Voice confirmation active — no screen interaction required.
        </p>
        <div className="kv">
          <span className="k">Voice state</span>
          <span className="v" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {voice.isListening ? <Mic size={14} color="var(--lime)" /> : <Volume2 size={14} />}
            {voice.status}
          </span>
        </div>
        <div className="kv">
          <span className="k">ESP32 auto-SOS in</span>
          <span className="v">{secondsLeft}s</span>
        </div>
        {voice.lastTranscript && (
          <div className="kv">
            <span className="k">Heard</span>
            <span className="v">&ldquo;{voice.lastTranscript}&rdquo;</span>
          </div>
        )}
        {voice.error && (
          <p style={{ fontSize: 12.5, color: '#fbbf24', marginBottom: 0 }}>{voice.error}</p>
        )}
      </div>
    </div>
  )
}
