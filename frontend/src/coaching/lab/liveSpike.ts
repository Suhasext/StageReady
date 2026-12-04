import { RealtimeEvents, type RealtimeConnection } from '@elevenlabs/react'
import {
  COACHING_SESSION_CAP_SECONDS,
  SPIKE_CHUNK_MS,
  SPIKE_MAX_LIVE_SECONDS,
  SPIKE_ONSET_QUIET_MS,
  SPIKE_ONSET_RMS,
  SPIKE_TAIL_WAIT_MS,
} from '../coachingConfig'
import { openLiveCapture, pcmToBase64, type Chunk, type LiveCapture } from '../live/liveCapture'
import { NON_FATAL_SCRIBE_EVENTS, connectScribe, onScribeErrors, releaseLive, requestScribeToken } from '../live/scribeLive'
import { startStreamRecorder, type StreamRecorder } from '../live/streamRecorder'
import type { SlideChange, TimedWord } from './paceCompare'
import { slideAt, type CountEvent } from './slideAssignment'
import { normalizeWords } from './transcriptDiff'

// The Live coaching spike: one microphone stream feeds both Scribe Realtime (live text with word times) and a
// MediaRecorder (a recorded copy). Everything stays in memory. Nothing here logs audio, text or keys.

const MS_PER_SECOND = 1000
const START_TIMEOUT_MS = 10_000
/** Errors that a commit() can cause without the session being broken. */
const NON_FATAL: readonly RealtimeEvents[] = NON_FATAL_SCRIBE_EVENTS

export type Phase = 'idle' | 'starting' | 'live' | 'stopping' | 'stopped' | 'failed'

export interface TailResult {
  /** Text that had been heard but not yet committed when Stop was clicked. */
  pendingPartial: string
  commitCalled: boolean
  commitError: string | null
  /** True if a committed segment arrived after Stop. */
  committedAfterStop: boolean
  waitedMs: number
  textAfterStop: string
}

export interface RecordingInfo {
  blob: Blob
  mimeType: string
  bytes: number
  durationMs: number
}

/** One commit() sent because the presenter changed slide (the "Commit on every slide change" toggle). */
export interface ForcedCommit {
  /** The slide that was left. */
  slide: number
  requestedAtMs: number
  /** When the committed text came back (COMMITTED_TRANSCRIPT). Null if nothing came back. */
  textAtMs: number | null
  /** When the committed words with timestamps came back. Null if nothing came back. */
  timestampsAtMs: number | null
  textWords: number | null
  error: string | null
}

interface CoachWindow {
  startMs: number
  endMs: number | null
}

/** All the data the spike page shows. Mutated in place, then `onChange` tells React to render again. */
export class LiveSpike {
  phase: Phase = 'idle'
  error: string | null = null
  stopReason: 'user' | 'limit' | 'server cap' | null = null
  modelId: string | null = null
  sessionConfig: string | null = null
  contextRate: number | null = null
  limitSeconds = 0
  elapsedMs = 0
  audioSentMs = 0
  echoCancellation = true
  /** The "Commit on every slide change" toggle, fixed for the whole run. */
  commitOnSlideChange = false

  /** Per-method word assignments, as events on the audio clock. See slideAssignment.ts. */
  assignTimestamp: CountEvent[] = []
  assignSegment: CountEvent[] = []
  assignArrival: CountEvent[] = []
  forced: ForcedCommit[] = []
  /** Arrival gap between a committed text and its committed words with timestamps. Positive: the timestamps came later. */
  timestampGaps: number[] = []
  endMs = 0
  counts: Record<string, number> = {}
  serverErrors: string[] = []
  closeInfo: string | null = null

  /** Text of each committed segment (the COMMITTED_TRANSCRIPT event). This is the live transcript. */
  committedTexts: string[] = []
  /** Words with timestamps (the COMMITTED_TRANSCRIPT_WITH_TIMESTAMPS event). */
  words: TimedWord[] = []
  partial = ''
  slideChanges: SlideChange[] = []

  echoWords: string[] = []
  echoPartials = 0
  onsetToFirstText: number[] = []
  partialNewWord: number[] = []
  committedWord: number[] = []
  onsets = 0
  partialsWithWords = 0

  timestamps = { monotonic: null as boolean | null, segmentWarnings: 0, firstStartSec: null as number | null, lastEndSec: null as number | null }
  tail: TailResult | null = null
  recording: RecordingInfo | null = null
  tracksEnded: boolean | null = null

  private capture: LiveCapture | null = null
  private connection: RealtimeConnection | null = null
  private recorder: StreamRecorder | null = null
  private tickTimer: number | undefined
  private limitTimer: number | undefined
  private onStarted: (() => void) | null = null
  private onEarlyFail: ((message: string) => void) | null = null
  private coachWindows: CoachWindow[] = []
  private coachPlaying = false
  private awaitingOnset: number | null = null
  private loudRun = 0
  private quietMs = 0
  private speaking = false
  private lastPartialEndSec = 0
  private partialWordsInSegment = 0
  private forcedAwaitingText: ForcedCommit[] = []
  private forcedAwaitingTimestamps: ForcedCommit[] = []
  private textArrivals: number[] = []
  private timestampArrivals: number[] = []

  private readonly onChange: () => void

  constructor(onChange: () => void) {
    this.onChange = onChange
  }

  private notify() {
    this.onChange()
  }

  private count(name: string) {
    this.counts[name] = (this.counts[name] ?? 0) + 1
  }

  /** Audio clock in milliseconds since the first chunk was sent. Zero when not live. */
  clockMs(): number {
    return this.capture?.clockMs() ?? 0
  }

  private reset() {
    const fresh = new LiveSpike(this.onChange)
    const target = this as unknown as Record<string, unknown>
    const source = fresh as unknown as Record<string, unknown>
    for (const key of Object.keys(source)) {
      if (key !== 'onChange') target[key] = source[key]
    }
  }

  /** Opens the microphone and the live session. Uses credits. Call it only from a click. */
  async start(options: { echoCancellation: boolean; firstSlide: number | null; commitOnSlideChange: boolean }): Promise<void> {
    if (this.phase === 'starting' || this.phase === 'live' || this.phase === 'stopping') return
    this.reset()
    this.echoCancellation = options.echoCancellation
    this.commitOnSlideChange = options.commitOnSlideChange
    this.phase = 'starting'
    this.limitSeconds = Math.min(COACHING_SESSION_CAP_SECONDS, SPIKE_MAX_LIVE_SECONDS)
    this.notify()
    try {
      const token = await requestScribeToken(this.limitSeconds)
      this.modelId = token.modelId
      this.capture = await openLiveCapture({ echoCancellation: options.echoCancellation })
      this.contextRate = this.capture.contextRate

      const connection = connectScribe(token, { includeTimestamps: true })
      this.connection = connection
      this.wire(connection)
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('The live session did not start within 10 seconds.')), START_TIMEOUT_MS)
        this.onStarted = () => {
          window.clearTimeout(timer)
          resolve()
        }
        this.onEarlyFail = (message) => {
          window.clearTimeout(timer)
          reject(new Error(message))
        }
      })
    } catch (err) {
      await this.fail(err instanceof Error ? err.message : 'Could not start live transcription.')
      return
    }
    this.begin(options.firstSlide)
  }

  private begin(firstSlide: number | null) {
    const capture = this.capture
    if (!capture) return
    if (typeof MediaRecorder !== 'undefined') this.recorder = startStreamRecorder(capture.stream)
    if (firstSlide !== null) this.slideChanges.push({ slide: firstSlide, atMs: 0 })
    capture.arm((chunk) => this.onChunk(chunk))
    this.phase = 'live'
    this.tickTimer = window.setInterval(() => {
      this.elapsedMs = this.clockMs()
      this.notify()
    }, 250)
    this.limitTimer = window.setTimeout(() => void this.stop('limit'), Math.max(1, this.limitSeconds - 1) * MS_PER_SECOND)
    this.notify()
  }

  private wire(connection: RealtimeConnection) {
    connection.on(RealtimeEvents.OPEN, () => this.count('open'))
    connection.on(RealtimeEvents.SESSION_STARTED, (d) => {
      this.count('session_started')
      this.sessionConfig = JSON.stringify(d.config)
      this.onStarted?.()
    })
    connection.on(RealtimeEvents.PARTIAL_TRANSCRIPT, (d) => this.onPartial(d.text, d.words))
    connection.on(RealtimeEvents.COMMITTED_TRANSCRIPT, (d) => this.onCommittedText(d.text))
    connection.on(RealtimeEvents.COMMITTED_TRANSCRIPT_WITH_TIMESTAMPS, (d) => this.onCommittedWithTimestamps(d.words ?? []))
    connection.on(RealtimeEvents.CLOSE, (e) => {
      this.count('close')
      this.closeInfo = `code ${e.code}${e.reason ? ` (${e.reason})` : ''}`
      if (this.phase === 'starting') this.onEarlyFail?.(`The live connection closed before it started (${this.closeInfo}).`)
      else if (this.phase === 'live') void this.fail(`The live connection closed unexpectedly (${this.closeInfo}).`)
      this.notify()
    })
    onScribeErrors(connection, (event, error) => this.onServerError(event, { error }))
  }

  private onServerError(event: RealtimeEvents, data: unknown) {
    const text = typeof (data as { error?: unknown })?.error === 'string' ? (data as { error: string }).error : 'no details'
    const message = `${event}: ${text}`
    this.count(`error:${event}`)
    this.serverErrors.push(message)
    if (event === RealtimeEvents.SESSION_TIME_LIMIT_EXCEEDED && this.phase === 'live') {
      this.stopReason = 'server cap'
      void this.stop('server cap')
    } else if (this.phase === 'starting') this.onEarlyFail?.(message)
    else if (this.phase === 'live' && NON_FATAL.includes(event)) {
      // A throttled or empty commit does not end the session. It is counted and shown. If the server closes the connection, the CLOSE handler stops the run.
    } else if (this.phase === 'live') void this.fail(message)
    this.notify()
  }

  private onChunk(chunk: Chunk) {
    const connection = this.connection
    const capture = this.capture
    if (!connection || !capture || this.phase !== 'live') return
    try {
      connection.send({ audioBase64: pcmToBase64(chunk.pcm) })
    } catch (err) {
      void this.fail(`Sending audio failed: ${err instanceof Error ? err.message : 'unknown error'}`)
      return
    }
    const now = capture.clockMs()
    this.audioSentMs = now
    // Speech start detection, used only to time "start of speaking to first text".
    if (chunk.rms >= SPIKE_ONSET_RMS) {
      this.loudRun += 1
      this.quietMs = 0
      if (this.loudRun >= 2 && !this.speaking) {
        this.speaking = true
        this.onsets += 1
        if (this.awaitingOnset === null) this.awaitingOnset = now - this.loudRun * SPIKE_CHUNK_MS
      }
    } else {
      this.loudRun = 0
      this.quietMs += SPIKE_CHUNK_MS
      if (this.quietMs >= SPIKE_ONSET_QUIET_MS) {
        this.speaking = false
        this.awaitingOnset = null
      }
    }
  }

  private onPartial(text: string, words: { type: string; end?: number | null }[] | undefined) {
    this.count('partial_transcript')
    const now = this.clockMs()
    this.partial = text
    if (text.trim() && this.awaitingOnset !== null) {
      this.onsetToFirstText.push(now - this.awaitingOnset)
      this.awaitingOnset = null
    }
    if (words && words.length > 0) {
      this.partialsWithWords += 1
      const last = [...words].reverse().find((w) => w.type === 'word' && typeof w.end === 'number')
      if (last && typeof last.end === 'number' && last.end > this.lastPartialEndSec + 0.001) {
        this.partialNewWord.push(now - last.end * MS_PER_SECOND)
        this.lastPartialEndSec = last.end
      }
    }
    if (this.coachPlaying && text.trim()) this.echoPartials += 1
    // Method 3: no timestamps. A partial holds the whole segment so far, so only words beyond the most seen are new.
    // They are given to the slide showing when the partial arrived.
    const wordsNow = normalizeWords(text).length
    if (wordsNow > this.partialWordsInSegment) {
      const slide = slideAt(this.slideChanges, now)
      if (slide !== null) this.assignArrival.push({ atMs: now, slide, delta: wordsNow - this.partialWordsInSegment })
      this.partialWordsInSegment = wordsNow
    }
    this.notify()
  }

  /** A committed segment (text only). It resets the partial counter and, for method 2, is matched with a forced commit. */
  private onCommittedText(text: string) {
    this.count('committed_transcript')
    const now = this.clockMs()
    this.committedTexts.push(text)
    this.partial = ''
    this.partialWordsInSegment = 0
    const words = normalizeWords(text).length

    // Gap between this text and its words with timestamps (positive when the timestamps come later).
    const tsFirst = this.timestampArrivals.shift()
    if (tsFirst !== undefined) this.timestampGaps.push(tsFirst - now)
    else this.textArrivals.push(now)

    // Method 2: the first committed text after a forced commit is taken as its answer and given to the slide that was left.
    // Texts with no forced commit waiting go to the slide showing when they arrived.
    const forced = this.forcedAwaitingText.shift()
    const slide = forced ? forced.slide : slideAt(this.slideChanges, now)
    if (forced) {
      forced.textAtMs = now
      forced.textWords = words
      this.forcedAwaitingTimestamps.push(forced)
    }
    if (slide !== null && words > 0) this.assignSegment.push({ atMs: now, slide, delta: words })
    this.notify()
  }

  private onCommittedWithTimestamps(raw: { text: string; start?: number | null; end?: number | null; type: string }[]) {
    this.count('committed_transcript_with_timestamps')
    const now = this.clockMs()
    this.lastPartialEndSec = 0
    const segment: TimedWord[] = []
    for (const w of raw) {
      if (w.type !== 'word' || typeof w.start !== 'number' || typeof w.end !== 'number') continue
      segment.push({ text: w.text, startSec: w.start, endSec: w.end })
    }
    const first = segment[0]
    if (first && this.timestamps.lastEndSec !== null && first.startSec < this.timestamps.lastEndSec - 0.25) {
      this.timestamps.monotonic = false
      this.timestamps.segmentWarnings += 1
    } else if (first && this.timestamps.monotonic === null) {
      this.timestamps.monotonic = true
    }
    for (const w of segment) {
      this.committedWord.push(now - w.endSec * MS_PER_SECOND)
      if (this.coachWindows.some((c) => w.startSec * MS_PER_SECOND < (c.endMs ?? now) && w.endSec * MS_PER_SECOND > c.startMs)) this.echoWords.push(w.text)
    }
    // Method 1: each word goes to the slide showing at the word's own start time.
    const perSlide = new Map<number, number>()
    for (const w of segment) {
      const slide = slideAt(this.slideChanges, w.startSec * MS_PER_SECOND)
      if (slide !== null) perSlide.set(slide, (perSlide.get(slide) ?? 0) + 1)
    }
    for (const [slide, delta] of perSlide) this.assignTimestamp.push({ atMs: now, slide, delta })
    const textFirst = this.textArrivals.shift()
    if (textFirst !== undefined) this.timestampGaps.push(now - textFirst)
    else this.timestampArrivals.push(now)
    const forced = this.forcedAwaitingTimestamps.shift()
    if (forced) forced.timestampsAtMs = now
    if (first && this.timestamps.firstStartSec === null) this.timestamps.firstStartSec = first.startSec
    const last = segment[segment.length - 1]
    if (last) this.timestamps.lastEndSec = last.endSec
    this.words.push(...segment)
    this.notify()
  }

  /**
   * Records the presenter moving to a slide, on the same audio clock as the word times.
   * With "Commit on every slide change" on, it also calls commit() at that moment, for the slide that was left.
   */
  slideChanged(slide: number) {
    if (this.phase !== 'live') return
    const now = this.clockMs()
    const left = this.slideChanges.at(-1)?.slide ?? null
    this.slideChanges.push({ slide, atMs: now })
    if (!this.commitOnSlideChange || left === null || left === slide || !this.connection) return
    const forced: ForcedCommit = { slide: left, requestedAtMs: now, textAtMs: null, timestampsAtMs: null, textWords: null, error: null }
    this.forced.push(forced)
    try {
      this.connection.commit()
      this.forcedAwaitingText.push(forced)
      this.count('commit_sent')
    } catch (err) {
      forced.error = err instanceof Error ? err.message : 'commit failed'
    }
    this.notify()
  }

  /** The coach's audio started or ended playing. Words heard during that window are flagged as possible echo. */
  markCoachStart() {
    if (this.phase !== 'live') return
    this.coachWindows.push({ startMs: this.clockMs(), endMs: null })
    this.coachPlaying = true
  }

  markCoachEnd() {
    const open = this.coachWindows.find((c) => c.endMs === null)
    if (open) open.endMs = this.clockMs()
    this.coachPlaying = false
  }

  /** Ends the session the normal way: stops sending, asks for the last segment, waits briefly, then releases everything. */
  async stop(reason: 'user' | 'limit' | 'server cap'): Promise<void> {
    if (this.phase !== 'live') return
    this.phase = 'stopping'
    this.stopReason = reason
    window.clearTimeout(this.limitTimer)
    window.clearInterval(this.tickTimer)
    this.capture?.disarm()
    this.elapsedMs = this.clockMs()
    this.endMs = this.elapsedMs
    this.notify()
    await this.stopRecorder()

    const pendingPartial = this.partial.trim()
    const before = this.committedTexts.length
    let commitError: string | null = null
    let commitCalled = false
    try {
      this.connection?.commit()
      commitCalled = true
    } catch (err) {
      commitError = err instanceof Error ? err.message : 'commit failed'
    }
    const started = performance.now()
    while (performance.now() - started < SPIKE_TAIL_WAIT_MS && this.committedTexts.length === before) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    this.tail = {
      pendingPartial,
      commitCalled,
      commitError,
      committedAfterStop: this.committedTexts.length > before,
      waitedMs: Math.round(performance.now() - started),
      textAfterStop: this.committedTexts.slice(before).join(' '),
    }
    await this.release()
    this.phase = 'stopped'
    this.notify()
  }

  private async fail(message: string) {
    if (this.phase === 'stopped' || this.phase === 'failed') return
    window.clearTimeout(this.limitTimer)
    window.clearInterval(this.tickTimer)
    this.error = message
    this.endMs = this.elapsedMs
    await this.stopRecorder()
    await this.release()
    this.phase = 'failed'
    this.notify()
  }

  private async stopRecorder(): Promise<void> {
    const recorder = this.recorder
    if (!recorder) return
    this.recorder = null
    this.recording = await recorder.stop()
  }

  /** Closes the connection and the Web Audio graph, then stops every microphone track. */
  private async release() {
    const connection = this.connection
    const capture = this.capture
    this.connection = null
    this.capture = null
    const ended = await releaseLive(connection, capture)
    if (ended !== null) this.tracksEnded = ended
  }

  /** For when the page is closed. Releases the microphone and the connection without waiting for anything. */
  dispose() {
    window.clearTimeout(this.limitTimer)
    window.clearInterval(this.tickTimer)
    if (this.phase === 'live' || this.phase === 'starting') {
      void this.stopRecorder().then(() => this.release())
    }
  }
}
