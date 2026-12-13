// Event-triggered Voice Confirmation & Hands-Free SOS Controller (Part B & C).
// Microphone and SpeechRecognition activate ONLY when BLE FE65 delivers a
// validated FALL_CONFIRMATION_REQUIRED event. Outside that state, mic stays off.

import { bleConnectionManager } from '../devices/ble/bleConnectionManager.js'

export const PROMPT_INITIAL =
  "Possible fall detected. Are you okay? Please say YES or I'M OKAY, or say NO or SEND SOS."
export const PROMPT_CLARIFY =
  "Sorry, I didn't understand. Please say YES if you are okay, or NO to send SOS."
export const PROMPT_CANCELLED =
  'Okay. Emergency alert cancelled. NAVICANE is returning to normal monitoring.'
export const PROMPT_SOS_SENT =
  'Emergency assistance has been requested.'
export const PROMPT_MIC_UNAVAILABLE =
  'Microphone or speech recognition is unavailable. Automatic SOS remains active.'

const SOS_PHRASES = [
  'send sos',
  'help me',
  'i need help',
  'emergency',
  'call for help',
  'not okay',
  'not ok',
]

const OK_PHRASES = [
  "i'm okay",
  'i am okay',
  'im okay',
  "i'm ok",
  'i am ok',
  'im ok',
  'i am fine',
  "i'm fine",
  'im fine',
  "i'm safe",
  'i am safe',
  'im safe',
  'no emergency',
]

export function matchFallVoiceCommand(transcript, confidence = 1) {
  if (typeof transcript !== 'string' || !transcript.trim()) {
    return { intent: 'UNCLEAR', phrase: '' }
  }
  if (typeof confidence === 'number' && Number.isFinite(confidence) && confidence < 0.45) {
    return { intent: 'UNCLEAR', phrase: '' }
  }

  const normalized = transcript
    .toLowerCase()
    .replace(/[^\w\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // Priority to SOS if any emergency phrase is recognized (excluding "no emergency")
  for (const p of SOS_PHRASES) {
    if (p === 'emergency' && normalized.includes('no emergency')) continue
    if (normalized.includes(p)) {
      return { intent: 'FALL_SOS', phrase: p }
    }
  }
  if (!normalized.includes('no emergency') && /\b(no|nope)\b/.test(normalized)) {
    return { intent: 'FALL_SOS', phrase: 'no' }
  }
  for (const p of OK_PHRASES) {
    if (normalized.includes(p)) {
      return { intent: 'FALL_OK', phrase: p }
    }
  }
  if (/\b(yes|yeah|yep)\b/.test(normalized)) {
    return { intent: 'FALL_OK', phrase: 'yes' }
  }
  return { intent: 'UNCLEAR', phrase: '' }
}

function defaultGetSpeechSynthesis() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return window.speechSynthesis
  }
  return null
}

function defaultGetSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

export class VoiceFallController {
  constructor(deps = {}) {
    this.bleManager = deps.bleManager || bleConnectionManager
    this.getSpeechSynthesis = deps.getSpeechSynthesis || defaultGetSpeechSynthesis
    this.getSpeechRecognitionCtor = deps.getSpeechRecognitionCtor || defaultGetSpeechRecognitionCtor
    this.createUtterance = deps.createUtterance || ((text) => new SpeechSynthesisUtterance(text))

    this.listeners = new Set()
    this.unsubBle = null
    this.recognition = null
    this.activeEventId = null
    this.expiresAt = 0
    this.clarifiedOnce = false
    this.resolving = false

    this.state = {
      status: 'IDLE', // IDLE | SPEAKING_PROMPT | LISTENING | CLARIFYING | SENDING_RESPONSE | RESOLVED | FALLBACK_AUTO_SOS
      isListening: false,
      activeEventId: null,
      lastTranscript: '',
      lastMessage: '',
      error: '',
    }
  }

  getSnapshot() {
    return { ...this.state }
  }

  subscribe(fn) {
    this.listeners.add(fn)
    try { fn(this.getSnapshot()) } catch {}
    return () => this.listeners.delete(fn)
  }

  _patch(patch) {
    this.state = { ...this.state, ...patch }
    const snap = this.getSnapshot()
    this.listeners.forEach((fn) => {
      try { fn(snap) } catch {}
    })
  }

  start() {
    if (this.unsubBle) return
    this.unsubBle = this.bleManager.subscribe((bleSnap) => {
      const pending = bleSnap.pendingFallConfirmation
      if (pending && pending.eventId !== this.activeEventId) {
        this._beginFallConfirmation(pending)
      } else if (!pending && this.activeEventId) {
        this._stopAndReset()
      }
    })
  }

  stop() {
    if (this.unsubBle) {
      this.unsubBle()
      this.unsubBle = null
    }
    this._stopAndReset()
  }

  _stopRecognition() {
    if (this.recognition) {
      try { this.recognition.onresult = null } catch {}
      try { this.recognition.onerror = null } catch {}
      try { this.recognition.onend = null } catch {}
      try { this.recognition.abort ? this.recognition.abort() : this.recognition.stop() } catch {}
      this.recognition = null
    }
    if (this.state.isListening) {
      this._patch({ isListening: false })
    }
  }

  _stopAndReset() {
    this._stopRecognition()
    this.activeEventId = null
    this.expiresAt = 0
    this.clarifiedOnce = false
    this.resolving = false
    this._patch({
      status: 'IDLE',
      isListening: false,
      activeEventId: null,
    })
  }

  primeAudioAndSpeech() {
    const synth = this.getSpeechSynthesis()
    if (!synth || typeof synth.speak !== 'function') return
    try {
      if (typeof synth.getVoices === 'function') synth.getVoices()
      if (synth.paused && typeof synth.resume === 'function') synth.resume()
      const utt = this.createUtterance(' ')
      utt.volume = 0
      utt.rate = 2.0
      synth.speak(utt)
    } catch {}
  }

  _speak(text) {
    return new Promise((resolve) => {
      const synth = this.getSpeechSynthesis()
      if (!synth || typeof synth.speak !== 'function') {
        resolve(false)
        return
      }
      try {
        const needsCancel = Boolean((synth.speaking || synth.pending) && typeof synth.cancel === 'function')
        if (needsCancel) synth.cancel()
        if (synth.paused && typeof synth.resume === 'function') synth.resume()

        const utt = this.createUtterance(text)
        utt.lang = 'en-US'
        utt.rate = 0.95
        utt.volume = 1.0
        if (typeof synth.getVoices === 'function') {
          const voices = synth.getVoices() || []
          const chosen =
            voices.find((v) => v.localService && /^en/i.test(v.lang)) ||
            voices.find((v) => /^en/i.test(v.lang)) ||
            voices[0]
          if (chosen) utt.voice = chosen
        }

        let done = false
        const finish = (ok = true) => {
          if (done) return
          done = true
          clearTimeout(fallbackTimer)
          resolve(ok)
        }
        utt.onend = () => finish(true)
        utt.onerror = (ev) => {
          const errName = ev?.error || ''
          if (errName && errName !== 'interrupted' && errName !== 'canceled') {
            this._patch({ error: `Voice prompt error: ${errName}` })
          }
          finish(false)
        }
        const fallbackTimer = setTimeout(() => finish(true), 8000)

        // Chrome drops utterances if speak() is called in the exact same tick as cancel().
        if (needsCancel) {
          setTimeout(() => {
            try { synth.speak(utt) } catch { finish(false) }
          }, 50)
        } else {
          synth.speak(utt)
        }
      } catch {
        resolve(false)
      }
    })
  }

  async _beginFallConfirmation(pending) {
    this._stopRecognition()
    this.activeEventId = pending.eventId
    this.expiresAt = pending.expiresAt || (Date.now() + (pending.timeoutSec || 20) * 1000)
    this.clarifiedOnce = false
    this.resolving = false

    this._patch({
      status: 'SPEAKING_PROMPT',
      isListening: false,
      activeEventId: pending.eventId,
      lastTranscript: '',
      lastMessage: PROMPT_INITIAL,
      error: '',
    })

    await this._speak(PROMPT_INITIAL)
    if (this.activeEventId !== pending.eventId || this.resolving) return
    this._startRecognitionLoop(pending.eventId)
  }

  _startRecognitionLoop(eventId) {
    if (this.activeEventId !== eventId || this.resolving || Date.now() >= this.expiresAt) {
      this._stopRecognition()
      return
    }

    const RecCtor = this.getSpeechRecognitionCtor()
    if (!RecCtor) {
      this._patch({
        status: 'FALLBACK_AUTO_SOS',
        isListening: false,
        lastMessage: PROMPT_MIC_UNAVAILABLE,
        error: 'SpeechRecognition API is unavailable in this browser.',
      })
      this._speak(PROMPT_MIC_UNAVAILABLE)
      return
    }

    try {
      const rec = new RecCtor()
      rec.lang = 'en-US'
      rec.interimResults = false
      rec.continuous = false
      rec.maxAlternatives = 3
      this.recognition = rec

      this._patch({ status: 'LISTENING', isListening: true, error: '' })

      rec.onresult = (ev) => {
        if (this.activeEventId !== eventId || this.resolving) return
        const alt = ev?.results?.[0]?.[0]
        const transcript = alt?.transcript || ''
        const confidence = typeof alt?.confidence === 'number' ? alt.confidence : 1
        this._handleTranscript(eventId, transcript, confidence)
      }

      rec.onerror = (ev) => {
        if (this.activeEventId !== eventId || this.resolving) return
        const errCode = ev?.error || 'unknown'
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          this._stopRecognition()
          this._patch({
            status: 'FALLBACK_AUTO_SOS',
            isListening: false,
            lastMessage: PROMPT_MIC_UNAVAILABLE,
            error: `Microphone permission denied (${errCode}).`,
          })
          this._speak(PROMPT_MIC_UNAVAILABLE)
          return
        }
        // On no-speech / network / aborted within the 20s window, resume listening without extending timer
        this._stopRecognition()
        if (Date.now() < this.expiresAt && this.activeEventId === eventId && !this.resolving) {
          this._startRecognitionLoop(eventId)
        }
      }

      rec.onend = () => {
        if (this.recognition === rec) {
          this.recognition = null
          this._patch({ isListening: false })
          if (Date.now() < this.expiresAt && this.activeEventId === eventId && !this.resolving) {
            this._startRecognitionLoop(eventId)
          }
        }
      }

      rec.start()
    } catch (e) {
      this._stopRecognition()
      this._patch({
        status: 'FALLBACK_AUTO_SOS',
        isListening: false,
        lastMessage: PROMPT_MIC_UNAVAILABLE,
        error: e?.message || 'Unable to start speech recognition.',
      })
      this._speak(PROMPT_MIC_UNAVAILABLE)
    }
  }

  async _handleTranscript(eventId, transcript, confidence) {
    if (this.activeEventId !== eventId || this.resolving) return
    this._stopRecognition()
    this._patch({ lastTranscript: transcript })

    const match = matchFallVoiceCommand(transcript, confidence)
    if (match.intent === 'FALL_OK' || match.intent === 'FALL_SOS') {
      this.resolving = true
      this._patch({ status: 'SENDING_RESPONSE', isListening: false })
      try {
        await this.bleManager.respondToFallConfirmation(match.intent, eventId)
        const msg = match.intent === 'FALL_OK' ? PROMPT_CANCELLED : PROMPT_SOS_SENT
        this._patch({ status: 'RESOLVED', lastMessage: msg })
        await this._speak(msg)
      } catch (e) {
        this._patch({
          status: 'FALLBACK_AUTO_SOS',
          error: e?.message || 'Failed to deliver voice confirmation over BLE.',
        })
      } finally {
        this._stopAndReset()
      }
      return
    }

    // Unclear speech: ask once, then resume listening within the original 20s window
    if (!this.clarifiedOnce && Date.now() < this.expiresAt) {
      this.clarifiedOnce = true
      this._patch({ status: 'CLARIFYING', lastMessage: PROMPT_CLARIFY })
      await this._speak(PROMPT_CLARIFY)
    }
    if (this.activeEventId === eventId && !this.resolving && Date.now() < this.expiresAt) {
      this._startRecognitionLoop(eventId)
    }
  }
}

export const voiceFallController = new VoiceFallController()
