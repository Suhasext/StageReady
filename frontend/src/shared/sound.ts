// A tiny Web Audio synthesizer for UI sound effects. Every sound is built from oscillators and noise, so there are no audio files.
//
// Safety: while the microphone is open (a recording, the live coaching mic or a live voice Q&A), every effect is suppressed
// so speaker sounds never bleed into the recording. The user can also mute everything, and the choice is remembered.

const MUTE_KEY = 'stageready_sfx_muted'

let muted = readMuted()
let recordingActive = false
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
const listeners = new Set<() => void>()
const lastPlayed = new Map<string, number>()

function readMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export const isMuted = () => muted

/** Flips the mute preference, saves it and returns the new value. */
export function toggleMute(): boolean {
  muted = !muted
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    // Storage can be blocked. The choice then lasts until the page closes.
  }
  listeners.forEach((fn) => fn())
  return muted
}

/** For useSyncExternalStore, so the header toggle follows the mute state. */
export function subscribeMute(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Call with true while the microphone is open and false when it is released. All effects are silent in between. */
export function setRecordingActive(active: boolean) {
  recordingActive = active
}

export const isRecordingActive = () => recordingActive

/** The shared context. It is created on the first user gesture (or the first sound), never at page load. */
function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

// Create the context at the first gesture so later sounds (for example the report chime) are allowed to play.
if (typeof document !== 'undefined') {
  const unlock = () => {
    if (!muted && !recordingActive) getContext()
  }
  document.addEventListener('pointerdown', unlock, { once: true, capture: true })
  document.addEventListener('keydown', unlock, { once: true, capture: true })
}

/** The context to play on, or null when sound is muted, the mic is open or the browser has no Web Audio. */
function start(name: string): AudioContext | null {
  if (muted || recordingActive) return null
  const now = performance.now()
  // The same effect twice within 30 ms is one gesture reported twice.
  if (now - (lastPlayed.get(name) ?? -1000) < 30) return null
  lastPlayed.set(name, now)
  return getContext()
}

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (!noise || noise.sampleRate !== c.sampleRate) {
    noise = c.createBuffer(1, Math.ceil(c.sampleRate * 0.3), c.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  return noise
}

/** A gain node that rises fast to `peak` and decays to silence at `end` seconds after `t`. */
function envelope(c: AudioContext, t: number, peak: number, attack: number, end: number): GainNode {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + end)
  g.connect(c.destination)
  return g
}

/** Soft low-passed pitch drop, 190 Hz to 85 Hz in about 45 ms. Squishy buttons and primary actions. */
export function playSquishThock() {
  const c = start('thock')
  if (!c) return
  const t = c.currentTime
  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(190, t)
  osc.frequency.exponentialRampToValueAtTime(85, t + 0.045)
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 520
  lp.Q.value = 0.7
  osc.connect(lp)
  lp.connect(envelope(c, t, 0.22, 0.004, 0.075))
  osc.start(t)
  osc.stop(t + 0.09)
}

/** Dry cardboard tap: a short band-passed noise burst over a faint 300 Hz thump, about 35 ms. Cards and drawer toggles. */
export function playCardTap() {
  const c = start('tap')
  if (!c) return
  const t = c.currentTime
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const bp = c.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 1800
  bp.Q.value = 1.4
  src.connect(bp)
  bp.connect(envelope(c, t, 0.16, 0.002, 0.035))
  src.start(t)
  src.stop(t + 0.05)

  const thump = c.createOscillator()
  thump.type = 'sine'
  thump.frequency.value = 300
  thump.connect(envelope(c, t, 0.09, 0.002, 0.035))
  thump.start(t)
  thump.stop(t + 0.05)
}

/** Airy paper brush: band-passed noise that swells over 85 ms, then fades. Slides and moving between screens. */
export function playPaperFlip() {
  const c = start('flip')
  if (!c) return
  const t = c.currentTime
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const bp = c.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 0.9
  bp.frequency.setValueAtTime(1100, t)
  bp.frequency.exponentialRampToValueAtTime(3200, t + 0.085)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(0.07, t + 0.085)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17)
  src.connect(bp)
  bp.connect(g)
  g.connect(c.destination)
  src.start(t)
  src.stop(t + 0.2)
}

/** Warm two-note chime, G4 then B4, soft sine decay. Entering the Stage and a finished report. */
export function playStageChime() {
  const c = start('chime')
  if (!c) return
  const t = c.currentTime
  ;[392.0, 493.88].forEach((freq, i) => {
    const at = t + i * 0.14
    const osc = c.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = freq
    osc.connect(envelope(c, at, 0.1, 0.01, 1.0))
    osc.start(at)
    osc.stop(at + 1.05)
    // A very quiet octave above gives the note a little body.
    const overtone = c.createOscillator()
    overtone.type = 'triangle'
    overtone.frequency.value = freq * 2
    overtone.connect(envelope(c, at, 0.02, 0.01, 0.5))
    overtone.start(at)
    overtone.stop(at + 0.55)
  })
}
