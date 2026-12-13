// Earpiece Voice Guidance & Priority Manager (Section 9 & 10).
// Speaks ONLY important updates over the phone's audio output / Bluetooth earpiece:
// - Wall detected/ended (left/right) once per confirmed event
// - Critical front obstacle ("Obstacle very close ahead.")
// Strictly silent for approaching objects, ground anomalies, and normal readings.

import { bleConnectionManager } from '../devices/ble/bleConnectionManager.js'

export const PHRASE_WALL_LEFT = 'Wall on your left.'
export const PHRASE_WALL_RIGHT = 'Wall on your right.'
export const PHRASE_WALL_END_LEFT = 'Wall ended on your left.'
export const PHRASE_WALL_END_RIGHT = 'Wall ended on your right.'
export const PHRASE_CRITICAL_AHEAD = 'Obstacle very close ahead.'

// Priority levels (lower number = higher priority, matching Section 9)
export const ALERT_PRIORITY = Object.freeze({
  EMERGENCY_SOS: 1,
  CRITICAL_OBSTACLE: 2,
  GROUND_ANOMALY: 3,
  APPROACHING_OBJECT: 4,
  WALL_ANNOUNCEMENT: 5,
})

export function mapAlertEventToAnnouncement(evt) {
  if (!evt || typeof evt !== 'object' || evt.valid === false) return null
  const type = String(evt.event || '')
  const dir = String(evt.dir || '').toUpperCase()

  if (type === 'CRITICAL_OBSTACLE' && dir === 'FRONT') {
    return { text: PHRASE_CRITICAL_AHEAD, priority: ALERT_PRIORITY.CRITICAL_OBSTACLE }
  }
  if (type === 'WALL_DETECTED') {
    if (dir === 'LEFT') return { text: PHRASE_WALL_LEFT, priority: ALERT_PRIORITY.WALL_ANNOUNCEMENT }
    if (dir === 'RIGHT') return { text: PHRASE_WALL_RIGHT, priority: ALERT_PRIORITY.WALL_ANNOUNCEMENT }
  }
  if (type === 'WALL_ENDED') {
    if (dir === 'LEFT') return { text: PHRASE_WALL_END_LEFT, priority: ALERT_PRIORITY.WALL_ANNOUNCEMENT }
    if (dir === 'RIGHT') return { text: PHRASE_WALL_END_RIGHT, priority: ALERT_PRIORITY.WALL_ANNOUNCEMENT }
  }
  // Approaching objects and ground anomalies are vibration-only (never spoken)
  return null
}

function defaultGetSpeechSynthesis() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return window.speechSynthesis
  }
  return null
}

export class VoiceAlertGuidanceController {
  constructor(deps = {}) {
    this.bleManager = deps.bleManager || bleConnectionManager
    this.getSpeechSynthesis = deps.getSpeechSynthesis || defaultGetSpeechSynthesis
    this.createUtterance = deps.createUtterance || ((text) => new SpeechSynthesisUtterance(text))

    this.unsubBle = null
    this.handledEventIds = new Set()
    this.speakingPriority = null
    this.speaking = false
  }

  start() {
    if (this.unsubBle) return
    this.unsubBle = this.bleManager.subscribe((snap) => {
      if (!snap) return
      const evt = snap.lastAlertEvent
      if (!evt || !evt.eventId || this.handledEventIds.has(evt.eventId)) return
      this.handledEventIds.add(evt.eventId)
      if (this.handledEventIds.size > 150) {
        const oldest = this.handledEventIds.values().next().value
        this.handledEventIds.delete(oldest)
      }

      // Never interrupt an active fall confirmation / emergency SOS workflow
      if (snap.pendingFallConfirmation || evt.event === 'EMERGENCY_SOS') return

      const mapped = mapAlertEventToAnnouncement(evt)
      if (!mapped) return
      this._speakWithPriority(mapped.text, mapped.priority)
    })
  }

  stop() {
    if (this.unsubBle) {
      this.unsubBle()
      this.unsubBle = null
    }
    this.speaking = false
    this.speakingPriority = null
  }

  prime() {
    const synth = this.getSpeechSynthesis()
    if (!synth) return
    try {
      if (typeof synth.getVoices === 'function') synth.getVoices()
    } catch {}
  }

  _speakWithPriority(text, priority) {
    const synth = this.getSpeechSynthesis()
    if (!synth || typeof synth.speak !== 'function') return false

    // Do not allow lower-priority announcements to interrupt higher-priority speech
    if (this.speaking && this.speakingPriority !== null && priority >= this.speakingPriority) {
      return false
    }

    try {
      const needsCancel = Boolean((this.speaking || synth.speaking || synth.pending) && typeof synth.cancel === 'function')
      if (needsCancel) synth.cancel()
      if (synth.paused && typeof synth.resume === 'function') synth.resume()

      const utt = this.createUtterance(text)
      utt.lang = 'en-US'
      utt.rate = 1.0
      utt.volume = 1.0
      if (typeof synth.getVoices === 'function') {
        const voices = synth.getVoices() || []
        const chosen =
          voices.find((v) => v.localService && /^en/i.test(v.lang)) ||
          voices.find((v) => /^en/i.test(v.lang)) ||
          voices[0]
        if (chosen) utt.voice = chosen
      }

      this.speaking = true
      this.speakingPriority = priority
      const clear = () => {
        this.speaking = false
        this.speakingPriority = null
      }
      utt.onend = clear
      utt.onerror = clear

      if (needsCancel) {
        setTimeout(() => {
          try { synth.speak(utt) } catch { clear() }
        }, 50)
      } else {
        synth.speak(utt)
      }
      return true
    } catch {
      this.speaking = false
      this.speakingPriority = null
      return false
    }
  }
}

export const voiceAlertGuidance = new VoiceAlertGuidanceController()
