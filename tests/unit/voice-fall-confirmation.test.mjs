import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VoiceFallController,
  matchFallVoiceCommand,
  PROMPT_INITIAL,
  PROMPT_CLARIFY,
  PROMPT_CANCELLED,
  PROMPT_SOS_SENT,
  PROMPT_MIC_UNAVAILABLE,
} from '../../src/services/voiceFallConfirmation.js'

function createFakeBleManager() {
  const listeners = new Set()
  const responses = []
  let snap = { pendingFallConfirmation: null }
  return {
    responses,
    subscribe(fn) {
      listeners.add(fn)
      fn(snap)
      return () => listeners.delete(fn)
    },
    emitPending(pending) {
      snap = { pendingFallConfirmation: pending }
      listeners.forEach((fn) => fn(snap))
    },
    async respondToFallConfirmation(cmd, eventId) {
      responses.push({ cmd, eventId })
      snap = { pendingFallConfirmation: null }
      listeners.forEach((fn) => fn(snap))
      return { ok: true, acked: true, cmd, eventId }
    },
  }
}

function createFakeSpeechEnv() {
  const spoken = []
  const recognitions = []
  const synth = {
    cancel() {},
    speak(utt) {
      spoken.push(utt.text)
      setTimeout(() => { if (utt.onend) utt.onend() }, 5)
    },
  }
  class FakeRecognition {
    constructor() {
      this.started = false
      this.aborted = false
      recognitions.push(this)
    }
    start() { this.started = true }
    abort() { this.aborted = true }
    stop() { this.aborted = true }
    triggerResult(transcript, confidence = 0.95) {
      if (this.onresult) {
        this.onresult({ results: [[{ transcript, confidence }]] })
      }
    }
    triggerError(error) {
      if (this.onerror) this.onerror({ error })
    }
  }
  return {
    spoken,
    recognitions,
    deps: {
      getSpeechSynthesis: () => synth,
      getSpeechRecognitionCtor: () => FakeRecognition,
      createUtterance: (text) => ({ text }),
    },
  }
}

test('matchFallVoiceCommand recognizes safe phrases, yes/no, SOS phrases, priority, and low confidence', () => {
  assert.equal(matchFallVoiceCommand("I'm okay", 0.9).intent, 'FALL_OK')
  assert.equal(matchFallVoiceCommand('I am fine', 0.9).intent, 'FALL_OK')
  assert.equal(matchFallVoiceCommand('No emergency', 0.9).intent, 'FALL_OK')
  assert.equal(matchFallVoiceCommand('Yes', 0.9).intent, 'FALL_OK')
  assert.equal(matchFallVoiceCommand('Yes I am okay', 0.9).intent, 'FALL_OK')
  assert.equal(matchFallVoiceCommand('No', 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand('No I am not okay', 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand('Send SOS', 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand('Help me please', 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand("I'm okay, actually send SOS", 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand('Yes, send SOS', 0.9).intent, 'FALL_SOS')
  assert.equal(matchFallVoiceCommand('random words', 0.9).intent, 'UNCLEAR')
  assert.equal(matchFallVoiceCommand("I'm okay", 0.2).intent, 'UNCLEAR')
})

test('microphone stays inactive until FALL_CONFIRMATION_REQUIRED, then speaks prompt and handles I AM OKAY', async () => {
  const ble = createFakeBleManager()
  const env = createFakeSpeechEnv()
  const ctrl = new VoiceFallController({ bleManager: ble, ...env.deps })

  ctrl.start()
  assert.equal(ctrl.getSnapshot().isListening, false)
  assert.equal(env.recognitions.length, 0)

  ble.emitPending({ eventId: 'fall-10', timeoutSec: 20, expiresAt: Date.now() + 20000 })
  await new Promise((r) => setTimeout(r, 30))

  assert.equal(env.spoken[0], PROMPT_INITIAL)
  assert.equal(env.recognitions.length, 1)
  assert.equal(ctrl.getSnapshot().isListening, true)

  env.recognitions[0].triggerResult("I'm okay", 0.92)
  await new Promise((r) => setTimeout(r, 30))

  assert.deepEqual(ble.responses, [{ cmd: 'FALL_OK', eventId: 'fall-10' }])
  assert.equal(env.spoken[1], PROMPT_CANCELLED)
  assert.equal(ctrl.getSnapshot().isListening, false)
  assert.equal(ctrl.getSnapshot().status, 'IDLE')
  ctrl.stop()
})

test('handles unclear speech once, then SEND SOS, and handles permission denied safely', async () => {
  const ble = createFakeBleManager()
  const env = createFakeSpeechEnv()
  const ctrl = new VoiceFallController({ bleManager: ble, ...env.deps })
  ctrl.start()

  ble.emitPending({ eventId: 'fall-20', timeoutSec: 20, expiresAt: Date.now() + 20000 })
  await new Promise((r) => setTimeout(r, 30))
  env.recognitions[0].triggerResult('maybe', 0.9)
  await new Promise((r) => setTimeout(r, 30))

  assert.equal(env.spoken[1], PROMPT_CLARIFY)
  assert.equal(env.recognitions.length, 2)

  env.recognitions[1].triggerResult('Send SOS', 0.95)
  await new Promise((r) => setTimeout(r, 30))

  assert.deepEqual(ble.responses, [{ cmd: 'FALL_SOS', eventId: 'fall-20' }])
  assert.equal(env.spoken[2], PROMPT_SOS_SENT)

  // Permission denied keeps fallback active
  ble.emitPending({ eventId: 'fall-21', timeoutSec: 20, expiresAt: Date.now() + 20000 })
  await new Promise((r) => setTimeout(r, 30))
  env.recognitions[2].triggerError('not-allowed')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(ctrl.getSnapshot().status, 'FALLBACK_AUTO_SOS')
  assert.equal(env.spoken[env.spoken.length - 1], PROMPT_MIC_UNAVAILABLE)
  ctrl.stop()
})
