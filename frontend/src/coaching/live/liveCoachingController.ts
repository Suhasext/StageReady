import { RealtimeEvents, type RealtimeConnection } from '@elevenlabs/react'
import { ApiRequestError, transcribeAudio, type TranscribeResult } from '../../feasibility/api'
import { buildResult, type PresentationResult } from '../../presentation/transcript'
import type { SetupData } from '../../setup/SetupPage'
import { COACHING_SESSION_CAP_SECONDS, ECHO_TAIL_MS, LIVE_CAP_MARGIN_SECONDS, LIVE_TAIL_WAIT_MS, type CoachingOption } from '../coachingConfig'
import type { CoachingResult } from '../coachingResult'
import { CoachingSession } from '../coachingSession'
import { backendProvider } from '../feedbackProviders'
import { LiveCaptureError, openLiveCapture, pcmToBase64, type LiveCapture } from './liveCapture'
import { PartialWordTracker, isEchoWindow } from './partialWords'
import { NON_FATAL_SCRIBE_EVENTS, commitAndWait, connectScribe, onScribeErrors, releaseLive, requestScribeToken } from './scribeLive'
import { SpeechPlayer } from './speechPlayer'
import { startStreamRecorder, type StreamRecorder, type StreamRecording } from './streamRecorder'

// Live coaching in real mode: one microphone stream feeds the MediaRecorder (the recording that is transcribed for the
// Q&A and report, as in Silent mode) and Scribe Realtime (live words for the coach only). No React here and no copy:
// the page turns phases and issue codes into words. Credits are used only after start(), which the page calls on a click.

const MS_PER_SECOND = 1000
const START_TIMEOUT_MS = 10_000

export type LivePhase =
  | 'idle'
  | 'starting'
  | 'presenting'
  | 'stopping'
  | 'capped'
  | 'transcribing'
  | 'transcribe-error'
  | 'empty'
  | 'ready'
  | 'failed'

/** The live transcript for the coach. 'down' means it stopped mid-presentation; the recording continues. */
export type LiveStatus = 'off' | 'connecting' | 'listening' | 'down'

/** Why starting failed. The page shows its own text for each code. */
export type StartErrorCode = 'mic_denied' | 'mic_missing' | 'mic_failed' | 'audio_rate' | 'audio_failed' | 'token_failed' | 'session_failed' | 'recorder_failed'

/** Things that went wrong without stopping the presentation. */
export type NoticeCode = 'live_dropped' | 'tts_failed' | 'cap_reached' | 'recorder_failed'

export interface LiveNotice {
  id: number
  code: NoticeCode
  /** The technical detail (for example the server's message). Never presenter content. */
  detail: string | null
}

export interface LiveSnapshot {
  phase: LivePhase
  liveStatus: LiveStatus
  /** Wall time since the presentation started. */
  elapsedMs: number
  capMs: number
  startError: { code: StartErrorCode; detail: string | null } | null
  transcribeError: { code: string; message: string } | null
  notices: LiveNotice[]
  /** Words heard while the coach was speaking (or just after). Not counted for any slide. */
  echoWords: number
  /** Words counted for slides from the live transcript. */
  liveWords: number
  recording: { mimeType: string; bytes: number; durationMs: number } | null
  tracksReleased: boolean | null
  presentation: PresentationResult | null
  coaching: CoachingResult | null
}

export interface ControllerOptions {
  setup: SetupData
  title: string
  onChange: () => void
  /** Called once the batch transcript is ready, with what the Q&A and the report need. */
  onResult: (presentation: PresentationResult, coaching: CoachingResult) => void
}

const captureErrorCode = (err: unknown): StartErrorCode => (err instanceof LiveCaptureError ? err.code : 'mic_failed')
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

export class LiveCoachingController {
  readonly session: CoachingSession
  private readonly options: ControllerOptions
  private readonly player: SpeechPlayer
  private readonly words = new PartialWordTracker()
  private snapshot: LiveSnapshot
  private capture: LiveCapture | null = null
  private connection: RealtimeConnection | null = null
  private recorder: StreamRecorder | null = null
  private recordingBlob: StreamRecording | null = null
  private startedAt = 0
  private tick: number | undefined
  private capTimer: number | undefined
  private committedCount = 0
  private nextNotice = 1
  private disposed = false

  constructor(options: ControllerOptions) {
    this.options = options
    this.player = new SpeechPlayer((event) => {
      if (event.type === 'failed') this.notice('tts_failed', event.error)
    })
    this.session = new CoachingSession({
      firstSlide: 1,
      provider: backendProvider(options.setup),
      now: () => this.capture?.clockMs() ?? 0,
      voice: (text) => this.player.speak(text),
      onChange: () => this.changed(),
    })
    this.snapshot = this.fresh()
  }

  private fresh(): LiveSnapshot {
    return {
      phase: 'idle',
      liveStatus: 'off',
      elapsedMs: 0,
      capMs: COACHING_SESSION_CAP_SECONDS * MS_PER_SECOND,
      startError: null,
      transcribeError: null,
      notices: [],
      echoWords: 0,
      liveWords: 0,
      recording: null,
      tracksReleased: null,
      presentation: null,
      coaching: null,
    }
  }

  get state(): LiveSnapshot {
    return this.snapshot
  }

  private set(patch: Partial<LiveSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    this.changed()
  }

  private changed() {
    if (!this.disposed) this.options.onChange()
  }

  private notice(code: NoticeCode, detail: string | null) {
    this.set({ notices: [...this.snapshot.notices, { id: this.nextNotice++, code, detail }] })
  }

  setOption(option: CoachingOption) {
    this.session.setOption(option)
  }

  slideChanged(slide: number) {
    if (this.snapshot.phase === 'presenting') this.session.slideChanged(slide, this.session.now())
  }

  coachMe() {
    if (this.snapshot.phase === 'presenting') this.session.coachMe(this.session.now())
  }

  /** Start presenting. Opens the microphone, the recorder and Scribe Realtime together. Uses credits. */
  async start(currentSlide: number): Promise<void> {
    const phase = this.snapshot.phase
    if (phase !== 'idle' && phase !== 'failed' && phase !== 'empty') return
    this.snapshot = { ...this.fresh(), phase: 'starting', liveStatus: 'connecting' }
    this.words.reset()
    this.committedCount = 0
    this.recordingBlob = null
    this.changed()

    let token
    try {
      token = await requestScribeToken(COACHING_SESSION_CAP_SECONDS)
    } catch (err) {
      return this.failStart('token_failed', err instanceof ApiRequestError ? `${err.message} [${err.code}]` : message(err))
    }
    if (this.disposed) return
    try {
      this.capture = await openLiveCapture({ echoCancellation: true })
    } catch (err) {
      return this.failStart(captureErrorCode(err), null)
    }
    if (this.disposed) return void this.releaseAll()

    try {
      const connection = connectScribe(token, { includeTimestamps: false })
      this.connection = connection
      await this.waitForSession(connection)
    } catch (err) {
      return this.failStart('session_failed', message(err))
    }
    if (this.disposed) return void this.releaseAll()

    try {
      this.recorder = startStreamRecorder(this.capture.stream)
      this.recorder.onFailure(() => this.notice('recorder_failed', null))
    } catch (err) {
      return this.failStart('recorder_failed', message(err))
    }

    this.session.reset(currentSlide)
    this.startedAt = performance.now()
    this.capture.arm((chunk) => {
      if (this.snapshot.liveStatus !== 'listening' || !this.connection) return
      try {
        this.connection.send({ audioBase64: pcmToBase64(chunk.pcm) })
      } catch (err) {
        this.liveDown(message(err))
      }
    })
    this.tick = window.setInterval(() => this.set({ elapsedMs: performance.now() - this.startedAt }), 250)
    const capMs = Math.max(1, COACHING_SESSION_CAP_SECONDS - LIVE_CAP_MARGIN_SECONDS) * MS_PER_SECOND
    this.capTimer = window.setTimeout(() => void this.finish('cap'), capMs)
    this.set({ phase: 'presenting', liveStatus: 'listening' })
  }

  private waitForSession(connection: RealtimeConnection): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false
      const done = (err?: Error) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (err) reject(err)
        else resolve()
      }
      const timer = window.setTimeout(() => done(new Error('The live session did not start within 10 seconds.')), START_TIMEOUT_MS)
      connection.on(RealtimeEvents.SESSION_STARTED, () => done())
      connection.on(RealtimeEvents.PARTIAL_TRANSCRIPT, (d) => this.feed(this.words.partial(d.text)))
      connection.on(RealtimeEvents.COMMITTED_TRANSCRIPT, (d) => {
        this.committedCount += 1
        this.feed(this.words.committed(d.text))
      })
      connection.on(RealtimeEvents.CLOSE, (e) => {
        const info = `closed (code ${e.code}${e.reason ? `, ${e.reason}` : ''})`
        if (!settled) done(new Error(`The live connection ${info} before it started.`))
        else if (this.snapshot.phase === 'presenting' && this.snapshot.liveStatus === 'listening') this.liveDown(info)
      })
      onScribeErrors(connection, (event, error) => {
        const text = `${event}: ${error}`
        if (!settled) return done(new Error(text))
        if (NON_FATAL_SCRIBE_EVENTS.includes(event)) return
        if (event === RealtimeEvents.SESSION_TIME_LIMIT_EXCEEDED) return void this.finish('cap')
        if (this.snapshot.phase === 'presenting') this.liveDown(text)
      })
    })
  }

  /** New live words. Words heard while the coach speaks (or just after) may be its own voice, so they are not counted. */
  private feed(tokens: string[]) {
    if (tokens.length === 0 || this.snapshot.phase !== 'presenting' || this.session.ended) return
    const now = this.session.now()
    if (isEchoWindow(now, this.session.speaking, this.session.lastSpeechEndMs, ECHO_TAIL_MS)) {
      this.set({ echoWords: this.snapshot.echoWords + tokens.length })
      return
    }
    this.session.words(tokens.length, now, tokens)
    this.set({ liveWords: this.snapshot.liveWords + tokens.length })
  }

  /** The live transcript stopped. The recording and the presentation continue, and End Presentation still works. */
  private liveDown(detail: string) {
    if (this.snapshot.liveStatus === 'down') return
    const connection = this.connection
    this.connection = null
    try {
      connection?.close()
    } catch {
      // already closed
    }
    this.set({ liveStatus: 'down' })
    this.notice('live_dropped', detail)
  }

  private async failStart(code: StartErrorCode, detail: string | null) {
    await this.releaseAll()
    this.set({ phase: 'failed', liveStatus: 'off', startError: { code, detail } })
  }

  /** End Presentation. Stops the coach audio, commits and closes the live session, stops the recorder, releases the microphone, then transcribes. */
  end(): Promise<void> {
    return this.finish('user')
  }

  private async finish(reason: 'user' | 'cap') {
    if (this.snapshot.phase !== 'presenting') return
    this.set({ phase: 'stopping' })
    window.clearTimeout(this.capTimer)
    window.clearInterval(this.tick)
    this.player.stop()

    const connection = this.connection
    if (connection && this.snapshot.liveStatus === 'listening') {
      this.capture?.disarm()
      const before = this.committedCount
      await commitAndWait(connection, () => this.committedCount > before, LIVE_TAIL_WAIT_MS)
    }
    this.capture?.disarm()
    const summary = this.session.end(this.session.now())
    const recording = (await this.recorder?.stop()) ?? null
    this.recorder = null
    const tracksReleased = await this.releaseAll()
    this.recordingBlob = recording
    const coaching: CoachingResult = { summary, transcriptSource: 'batch transcript' }
    this.set({
      elapsedMs: performance.now() - this.startedAt,
      liveStatus: 'off',
      tracksReleased,
      coaching,
      recording: recording ? { mimeType: recording.mimeType, bytes: recording.bytes, durationMs: recording.durationMs } : null,
    })
    if (reason === 'cap') {
      this.notice('cap_reached', null)
      this.set({ phase: 'capped' })
      return
    }
    await this.transcribe()
  }

  /** Sends the recording to /api/transcribe, as Silent mode does. On failure the recording is kept for Retry. */
  async transcribe(): Promise<void> {
    const rec = this.recordingBlob
    const coaching = this.snapshot.coaching
    if (!rec || !coaching) return
    if (rec.bytes === 0) return this.set({ phase: 'empty', transcribeError: null })
    this.set({ phase: 'transcribing', transcribeError: null })
    let transcription: TranscribeResult
    try {
      transcription = await transcribeAudio(rec.blob)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'empty_transcript') return this.set({ phase: 'empty' })
      return this.set({
        phase: 'transcribe-error',
        transcribeError: { code: err instanceof ApiRequestError ? err.code : 'unknown', message: message(err) },
      })
    }
    if (this.disposed) return
    const presentation = buildResult({
      title: this.options.title,
      transcription,
      durationMs: rec.durationMs,
      recording: { mimeType: rec.mimeType, bytes: rec.bytes, tracksReleased: this.snapshot.tracksReleased ?? false },
      fixture: false,
    })
    if (!presentation.transcript) return this.set({ phase: 'empty' })
    this.set({ phase: 'ready', presentation })
    this.options.onResult(presentation, coaching)
  }

  /** Back to the start, for example after an empty recording. Drops the recording. */
  startOver() {
    const phase = this.snapshot.phase
    if (phase !== 'empty' && phase !== 'failed' && phase !== 'transcribe-error' && phase !== 'capped') return
    this.recordingBlob = null
    this.snapshot = this.fresh()
    this.session.reset(1)
  }

  private async releaseAll(): Promise<boolean | null> {
    const connection = this.connection
    const capture = this.capture
    this.connection = null
    this.capture = null
    return releaseLive(connection, capture)
  }

  /** The page is open. Called by the hook on mount, so React's development double mount does not leave it disposed. */
  attach() {
    this.disposed = false
  }

  /** The page is closing. Stops the audio, the timers, the recorder and the microphone. Nothing is sent anywhere. */
  dispose() {
    this.disposed = true
    window.clearTimeout(this.capTimer)
    window.clearInterval(this.tick)
    this.player.stop()
    const active = this.snapshot.phase === 'starting' || this.snapshot.phase === 'presenting' || this.snapshot.phase === 'stopping'
    if (active && !this.session.ended) this.session.end(this.session.now())
    void this.recorder?.stop()
    this.recorder = null
    void this.releaseAll()
  }
}
