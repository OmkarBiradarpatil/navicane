import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VoiceAlertGuidanceController,
  mapAlertEventToAnnouncement,
  PHRASE_WALL_LEFT,
  PHRASE_WALL_RIGHT,
  PHRASE_WALL_END_LEFT,
  PHRASE_WALL_END_RIGHT,
  PHRASE_CRITICAL_AHEAD,
} from '../../src/services/voiceAlertGuidance.js'

function createFakeBle() {
  const listeners = new Set()
  let snap = { lastAlertEvent: null, pendingFallConfirmation: null }
  return {
    subscribe(fn) {
      listeners.add(fn)
      fn(snap)
      return () => listeners.delete(fn)
    },
    emitAlert(evt, extra = {}) {
      snap = { ...snap, lastAlertEvent: evt, ...extra }
      listeners.forEach((fn) => fn(snap))
    },
  }
}

function createFakeSynth() {
  const spoken = []
  let cancelled = 0
  let activeUtt = null
  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [{ lang: 'en-US', localService: true }],
    cancel() {
      cancelled += 1
      synth.speaking = false
      activeUtt = null
    },
    speak(utt) {
      synth.speaking = true
      activeUtt = utt
      spoken.push(utt.text)
    },
    finishCurrent() {
      synth.speaking = false
      const u = activeUtt
      activeUtt = null
      if (u && u.onend) u.onend()
    },
  }
  return {
    spoken,
    getCancelled: () => cancelled,
    finishCurrent: () => synth.finishCurrent(),
    synth,
  }
}

test('mapAlertEventToAnnouncement speaks only walls and critical front obstacle, keeping approach and ground silent', () => {
  assert.equal(mapAlertEventToAnnouncement({ event: 'WALL_DETECTED', dir: 'LEFT', valid: true }).text, PHRASE_WALL_LEFT)
  assert.equal(mapAlertEventToAnnouncement({ event: 'WALL_DETECTED', dir: 'RIGHT', valid: true }).text, PHRASE_WALL_RIGHT)
  assert.equal(mapAlertEventToAnnouncement({ event: 'WALL_ENDED', dir: 'LEFT', valid: true }).text, PHRASE_WALL_END_LEFT)
  assert.equal(mapAlertEventToAnnouncement({ event: 'WALL_ENDED', dir: 'RIGHT', valid: true }).text, PHRASE_WALL_END_RIGHT)
  assert.equal(mapAlertEventToAnnouncement({ event: 'CRITICAL_OBSTACLE', dir: 'FRONT', valid: true }).text, PHRASE_CRITICAL_AHEAD)

  assert.equal(mapAlertEventToAnnouncement({ event: 'OBSTACLE_APPROACHING', dir: 'FRONT', valid: true }), null)
  assert.equal(mapAlertEventToAnnouncement({ event: 'OBSTACLE_APPROACHING', dir: 'LEFT', valid: true }), null)
  assert.equal(mapAlertEventToAnnouncement({ event: 'GROUND_POSSIBLE_DEPRESSION', dir: 'DOWNWARD', valid: true }), null)
  assert.equal(mapAlertEventToAnnouncement({ event: 'GROUND_POSSIBLE_RAISED_SURFACE', dir: 'DOWNWARD', valid: true }), null)
  assert.equal(mapAlertEventToAnnouncement({ event: 'CRITICAL_OBSTACLE', dir: 'FRONT', valid: false }), null)
})

test('VoiceAlertGuidanceController deduplicates eventIds, enforces priority, and never interrupts fall/SOS', async () => {
  const ble = createFakeBle()
  const env = createFakeSynth()
  const ctrl = new VoiceAlertGuidanceController({
    bleManager: ble,
    getSpeechSynthesis: () => env.synth,
    createUtterance: (text) => ({ text }),
  })
  ctrl.start()

  // Wall detected once; duplicate eventId ignored
  ble.emitAlert({ eventId: 'evt-1', event: 'WALL_DETECTED', dir: 'LEFT', valid: true })
  assert.deepEqual(env.spoken, [PHRASE_WALL_LEFT])
  ble.emitAlert({ eventId: 'evt-1', event: 'WALL_DETECTED', dir: 'LEFT', valid: true })
  assert.deepEqual(env.spoken, [PHRASE_WALL_LEFT])

  // Critical front obstacle preempts lower-priority wall speech
  ble.emitAlert({ eventId: 'evt-2', event: 'CRITICAL_OBSTACLE', dir: 'FRONT', valid: true })
  await new Promise((r) => setTimeout(r, 70))
  assert.equal(env.getCancelled(), 1)
  assert.deepEqual(env.spoken, [PHRASE_WALL_LEFT, PHRASE_CRITICAL_AHEAD])

  // Lower-priority wall speech cannot interrupt active critical speech
  ble.emitAlert({ eventId: 'evt-3', event: 'WALL_ENDED', dir: 'LEFT', valid: true })
  assert.deepEqual(env.spoken, [PHRASE_WALL_LEFT, PHRASE_CRITICAL_AHEAD])

  env.finishCurrent()

  // Active fall confirmation blocks obstacle/wall announcements
  ble.emitAlert(
    { eventId: 'evt-4', event: 'CRITICAL_OBSTACLE', dir: 'FRONT', valid: true },
    { pendingFallConfirmation: { eventId: 'fall-1' } }
  )
  assert.deepEqual(env.spoken, [PHRASE_WALL_LEFT, PHRASE_CRITICAL_AHEAD])

  ctrl.stop()
})
