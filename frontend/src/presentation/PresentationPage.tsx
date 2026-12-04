import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiRequestError, transcribeAudio, type TranscribeResult } from '../feasibility/api'
import { fixtureTranscription } from '../fixtures'
import type { SetupData } from '../setup/SetupPage'
import { useRecorder, type RecordingResult } from '../shared/useRecorder'
import { PERSONA_CARDS } from '../setup/personas'
import { Btn } from '../shared/Btn'
import { ensureAccessCode } from '../shared/accessCode'
import { displayTitle } from '../shared/displayTitle'
import { useMicOpen, useSessionActivity } from '../shared/sessionActivity'
import { checkUploadSize } from '../shared/uploadSize'
import { CAP_WARNING_MS, RECORDING_CAP_MS, buildResult, formatClock, presentationTitle, type PresentationResult } from './transcript'

type Phase =
  | 'ready'
  | 'requesting'
  | 'mic-error'
  | 'recording'
  | 'stopping'
  | 'capped'
  | 'transcribing'
  | 'transcribe-error'
  | 'empty'
  | 'done'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.')

export function PresentationPage({
  setup,
  fixtureMode,
  existing,
  onResult,
  onContinue,
  onBack,
}: {
  setup: SetupData
  fixtureMode: boolean
  /** A transcript from an earlier visit to this screen. Read once when the screen opens. */
  existing: PresentationResult | null
  onResult: (result: PresentationResult | null) => void
  onContinue: () => void
  onBack: () => void
}) {
  const recorder = useRecorder()
  const title = presentationTitle(setup.pdf.fileName)

  const [phase, setPhase] = useState<Phase>(existing ? 'done' : 'ready')
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [durationMs, setDurationMs] = useState(existing?.durationMs ?? 0)
  const [recording, setRecording] = useState<RecordingResult | null>(null)
  const [micReleased, setMicReleased] = useState<boolean | null>(null)
  const [runFixture, setRunFixture] = useState(existing?.fixture ?? false)
  const [message, setMessage] = useState<string | null>(null)
  const [result, setResult] = useState<PresentationResult | null>(existing)
  const endingRef = useRef(false)

  const transcribe = async (rec: RecordingResult | null, recordedMs: number, fixture: boolean) => {
    setPhase('transcribing')
    setMessage(null)
    try {
      let transcription: TranscribeResult
      let duration = recordedMs
      if (fixture) {
        await sleep(800)
        transcription = fixtureTranscription()
        // The simulated recording has no real length, so pace uses the fixture's own duration.
        duration = (transcription.audioDurationSecs ?? 0) * 1000
        setDurationMs(duration)
      } else {
        if (!rec) throw new Error('There is no recording to transcribe. Record again.')
        transcription = await transcribeAudio(rec.blob)
      }
      const built = buildResult({
        title,
        transcription,
        durationMs: duration,
        recording: rec ? { mimeType: rec.mimeType, bytes: rec.bytes, tracksReleased: rec.tracksEndedAfterStop } : null,
        fixture,
      })
      if (!built.transcript) {
        setMessage('No speech was detected in the recording. Check that the right microphone is selected, then record again.')
        setPhase('empty')
        return
      }
      setResult(built)
      onResult(built)
      setPhase('done')
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'empty_transcript') {
        setMessage('No speech was detected in the recording. Check that the right microphone is selected, then record again.')
        setPhase('empty')
        return
      }
      setMessage(errorMessage(err))
      setPhase('transcribe-error')
    }
  }

  const startRecording = async () => {
    // The demo asks for its access code before the first action that spends credits (fixture runs spend none).
    if (!fixtureMode && !(await ensureAccessCode())) return
    endingRef.current = false
    setMessage(null)
    setResult(null)
    setRecording(null)
    setMicReleased(null)
    setDurationMs(0)
    onResult(null)
    const fixture = fixtureMode
    setRunFixture(fixture)
    if (!fixture) {
      setPhase('requesting')
      try {
        await recorder.start()
      } catch (err) {
        setMessage(errorMessage(err))
        setPhase('mic-error')
        return
      }
    }
    const t = Date.now()
    setStartedAt(t)
    setNow(t)
    setPhase('recording')
  }

  const endPresentation = async (reason: 'button' | 'cap') => {
    if (endingRef.current) return
    endingRef.current = true
    setPhase('stopping')
    let rec: RecordingResult | null = null
    let recordedMs = Date.now() - startedAt
    if (!runFixture) {
      try {
        rec = await recorder.stop()
      } catch {
        setMessage('The recording failed and could not be saved. Record again.')
        setPhase('empty')
        return
      }
      recordedMs = rec.durationMs
      setRecording(rec)
      setMicReleased(rec.tracksEndedAfterStop)
      if (rec.bytes === 0) {
        setMessage('Nothing was recorded. Check your microphone, then record again.')
        setPhase('empty')
        return
      }
    }
    setDurationMs(recordedMs)
    if (reason === 'cap') {
      setPhase('capped')
      return
    }
    await transcribe(rec, recordedMs, runFixture)
  }

  const recordAgain = () => {
    if (recording) URL.revokeObjectURL(recording.url)
    setRecording(null)
    setResult(null)
    setMessage(null)
    onResult(null)
    setPhase('ready')
  }

  // The clock and the safety cap. Silence never ends the recording; only End Presentation or the cap does.
  const onTick = useEffectEvent(() => {
    const t = Date.now()
    setNow(t)
    if (t - startedAt >= RECORDING_CAP_MS) void endPresentation('cap')
  })
  useEffect(() => {
    if (phase !== 'recording') return
    const id = window.setInterval(onTick, 250)
    return () => window.clearInterval(id)
  }, [phase])

  // A recording or a transcription in progress is lost if the user leaves, so App asks first. Fixture runs hold nothing live.
  useSessionActivity(!runFixture && (phase === 'recording' || phase === 'requesting' || phase === 'stopping' || phase === 'transcribing'))

  // The microphone is open from the permission request until it is released, so UI sounds stay silent (see shared/sound.ts).
  useMicOpen(!runFixture && (phase === 'requesting' || phase === 'recording' || phase === 'stopping'))

  const recordingNow = phase === 'recording'
  const elapsed = recordingNow ? now - startedAt : durationMs
  const remaining = RECORDING_CAP_MS - elapsed
  const showCapWarning = recordingNow && remaining <= CAP_WARNING_MS
  // The recording must fit the upload limit of the Vercel demo. Warn while it grows, and explain after if it is too big to send.
  const liveSize = recordingNow && !runFixture ? checkUploadSize(recorder.bytes) : null
  const tooLarge = phase === 'transcribe-error' && recording !== null && checkUploadSize(recording.bytes).level === 'too_large'
  const busy = phase === 'requesting' || phase === 'stopping' || phase === 'transcribing'

  const micStatus = (() => {
    if (runFixture && phase !== 'ready') return 'Not used (fixture mode, simulated recording)'
    switch (phase) {
      case 'ready':
        return fixtureMode ? 'Not used in fixture mode' : 'Off. Your browser will ask for permission when you start.'
      case 'requesting':
        return 'Waiting for microphone permission…'
      case 'mic-error':
        return 'Not available'
      case 'recording':
        return 'On, recording'
      default:
        if (micReleased === null) return 'Off'
        return micReleased ? 'Off, released' : 'Warning: the microphone was not fully released'
    }
  })()

  const personaCard = PERSONA_CARDS.find((c) => c.id === setup.persona)

  const statusText = recordingNow
    ? runFixture
      ? 'Recording (simulated)'
      : 'Recording'
    : {
        ready: 'Not recording yet',
        requesting: 'Starting…',
        'mic-error': 'Microphone not available',
        recording: '',
        stopping: 'Stopping…',
        capped: 'Recording stopped at the safety limit',
        transcribing: 'Transcribing…',
        'transcribe-error': 'Transcription failed',
        empty: 'Nothing to transcribe',
        done: 'Transcript ready',
      }[phase]

  return (
    <main className="page space-y-6">
      <header className="space-y-1">
        <Btn variant="plain" size="sm" onClick={onBack}>
          ← Back to Setup
        </Btn>
        <p className="eyebrow">Silent mode · audience: {personaCard?.name ?? setup.persona}</p>
        <h1>{displayTitle(title)}</h1>
      </header>

      <div className="stage">
        {/* ---------- left: the room ---------- */}
        <div className="space-y-5">
          <section className="card tilt-none space-y-4" aria-label="The room">
            <div aria-live="polite" className="flex items-center gap-3">
              <span className="rec-dot" data-idle={!recordingNow} aria-hidden="true" />
              <h2 className="text-3xl">{statusText}</h2>
            </div>

            {recordingNow ? (
              <p className="callout">
                The AI audience is listening silently. Nothing will speak or interrupt you, and pauses will not end the recording. Click <b>End Presentation</b>{' '}
                when you have finished.
              </p>
            ) : (
              (phase === 'ready' || phase === 'requesting') && (
                <p className="t-pencil">
                  {personaCard ? `${personaCard.name}: ${personaCard.focus} ` : ''}
                  Present out loud as you would on the day. When you click Start recording, the AI audience stays silent until you end the presentation.
                </p>
              )
            )}

            {fixtureMode && (phase === 'ready' || phase === 'requesting') && (
              <p data-tone="fixture" className="callout">
                Fixture mode: no microphone is used and the synthetic transcript is shown at the end.
              </p>
            )}

            {recordingNow && !runFixture && recorder.failure && (
              <p role="alert" data-tone="error" className="callout font-medium">
                <b>Recorder problem.</b> {recorder.failure} Click End Presentation to keep what was recorded so far, then record again if needed.
              </p>
            )}

            {liveSize && liveSize.level !== 'ok' && (
              <p role="alert" data-tone="error" className="callout font-medium">
                <b>Upload size.</b>{' '}
                {liveSize.level === 'near_limit'
                  ? liveSize.message
                  : 'The recording is now over the size the demo can upload, so it cannot be sent for transcription. Nothing stops it automatically. Click End Presentation, then record a shorter talk.'}
              </p>
            )}

            {showCapWarning && (
              <p role="alert" data-tone="error" className="callout font-medium">
                <b>Safety limit.</b> The recording stops automatically at {formatClock(RECORDING_CAP_MS)}. About {formatClock(Math.max(0, remaining))} left. Finish
                up and click End Presentation.
              </p>
            )}

            {phase === 'mic-error' && (
              <div role="alert" data-tone="error" className="callout space-y-2">
                <p>
                  <b>Microphone problem.</b> {message}
                </p>
                <p>If you blocked the microphone, click the camera or lock icon in Chrome's address bar, allow the microphone, then try again.</p>
                <Btn onClick={() => void startRecording()}>Try again</Btn>
              </div>
            )}

            {phase === 'capped' && (
              <div className="callout space-y-2">
                <p>The recording reached the 20-minute safety limit and stopped. Your recording is kept. Transcribe it to continue.</p>
                <Btn onClick={() => void transcribe(recording, durationMs, runFixture)}>Transcribe recording</Btn>
              </div>
            )}

            {phase === 'transcribing' && (
              <p role="status" className="callout">
                Transcribing… this can take a little while for a long talk.
              </p>
            )}

            {phase === 'transcribe-error' && (
              <div role="alert" data-tone="error" className="callout space-y-2">
                <p>
                  <b>{tooLarge ? 'Recording too large to upload.' : 'Transcription failed.'}</b> {message}
                </p>
                {recording && !tooLarge && (
                  <p>
                    Your recording is still in memory ({(recording.bytes / 1024).toFixed(0)} KB, {formatClock(recording.durationMs)}). Retry uses the same
                    recording.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {!tooLarge && <Btn onClick={() => void transcribe(recording, durationMs, runFixture)}>Retry</Btn>}
                  <Btn variant={tooLarge ? 'primary' : 'plain'} onClick={recordAgain}>
                    Record again
                  </Btn>
                </div>
              </div>
            )}

            {phase === 'empty' && (
              <div role="alert" data-tone="error" className="callout space-y-2">
                <p>{message}</p>
                <Btn onClick={recordAgain}>Record again</Btn>
              </div>
            )}
          </section>

          {phase === 'done' && result && (
            <section className="card alt tilt-none space-y-4" aria-label="Transcript">
              <h2 className="text-3xl">Transcript ready</h2>
              {result.fixture && (
                <p data-tone="fixture" className="callout">
                  Synthetic fixture transcript. Duration and pace use the fixture's {formatClock(result.durationMs)}, not a real recording.
                </p>
              )}
              <dl className="grid grid-cols-3 gap-3 text-center">
                {[
                  ['Words', String(result.wordCount)],
                  ['Duration', formatClock(result.durationMs)],
                  ['Average pace', result.wordsPerMinute === null ? '—' : `${result.wordsPerMinute} wpm`],
                ].map(([label, value]) => (
                  <div key={label} className="card small flat">
                    <dt className="t-pencil text-xs">{label}</dt>
                    <dd className="mono text-xl font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="max-h-72 overflow-auto whitespace-pre-wrap rounded border-2 border-[var(--ink)] bg-[var(--note)] p-3">{result.transcript}</p>
              <div className="space-y-1">
                <Btn size="lg" disabled={result.transcript.trim().length === 0} className="w-full" onClick={onContinue}>
                  Continue to Q&amp;A
                </Btn>
                <p className="t-pencil text-center text-sm">The AI audience will ask questions out loud. You will need your microphone again, and headphones help.</p>
              </div>
            </section>
          )}
        </div>

        {/* ---------- right: the desk ---------- */}
        <aside className="stage-side" aria-label="Recording controls">
          <section className="card alt small space-y-3">
            <p className="mono text-4xl" aria-label="Recording time">
              {formatClock(elapsed)}
              <span className="t-pencil ml-2 text-base">/ {formatClock(RECORDING_CAP_MS)}</span>
            </p>
            <p className="text-sm">
              <b>Microphone:</b> <span className="t-pencil">{micStatus}</span>
            </p>
          </section>

          {(phase === 'ready' || phase === 'requesting') && (
            <Btn size="lg" onClick={() => void startRecording()} disabled={busy}>
              Start recording
            </Btn>
          )}

          {recordingNow && (
            <Btn variant="danger" size="lg" onClick={() => void endPresentation('button')}>
              End Presentation
            </Btn>
          )}
        </aside>
      </div>
    </main>
  )
}
