import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiRequestError, transcribeAudio, type TranscribeResult } from '../feasibility/api'
import { fixtureTranscription } from '../fixtures'
import type { SetupData } from '../setup/SetupPage'
import { useRecorder, type RecordingResult } from '../shared/useRecorder'
import { Btn } from '../shared/Btn'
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
  onResult,
  onContinue,
}: {
  setup: SetupData
  fixtureMode: boolean
  onResult: (result: PresentationResult | null) => void
  onContinue: () => void
}) {
  const recorder = useRecorder()
  const title = presentationTitle(setup.pdf.fileName)

  const [phase, setPhase] = useState<Phase>('ready')
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [durationMs, setDurationMs] = useState(0)
  const [recording, setRecording] = useState<RecordingResult | null>(null)
  const [micReleased, setMicReleased] = useState<boolean | null>(null)
  const [runFixture, setRunFixture] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [result, setResult] = useState<PresentationResult | null>(null)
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

  const recordingNow = phase === 'recording'
  const elapsed = recordingNow ? now - startedAt : durationMs
  const remaining = RECORDING_CAP_MS - elapsed
  const showCapWarning = recordingNow && remaining <= CAP_WARNING_MS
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

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <header>
        <p className="text-sm text-slate-500">StageReady · Presentation · audience: {setup.persona}</p>
        <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
      </header>

      <section className="space-y-4 rounded-lg border border-slate-300 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div aria-live="polite">
            {recordingNow ? (
              <p className="flex items-center gap-2 text-lg font-bold text-red-600">
                <span className="inline-block h-3 w-3 rounded-full bg-red-600" aria-hidden="true" />
                {runFixture ? 'Recording (simulated)' : 'Recording'}
              </p>
            ) : (
              <p className="text-lg font-semibold text-slate-600">
                {phase === 'ready' && 'Not recording yet'}
                {phase === 'requesting' && 'Starting…'}
                {phase === 'mic-error' && 'Microphone not available'}
                {phase === 'stopping' && 'Stopping…'}
                {phase === 'capped' && 'Recording stopped at the safety limit'}
                {phase === 'transcribing' && 'Transcribing…'}
                {phase === 'transcribe-error' && 'Transcription failed'}
                {phase === 'empty' && 'Nothing to transcribe'}
                {phase === 'done' && 'Transcript ready'}
              </p>
            )}
            <p className="text-sm text-slate-600">Microphone: {micStatus}</p>
          </div>
          <p className="font-mono text-4xl tabular-nums text-slate-900" aria-label="Recording time">
            {formatClock(elapsed)}
            <span className="ml-2 text-base text-slate-400">/ {formatClock(RECORDING_CAP_MS)}</span>
          </p>
        </div>

        {recordingNow && (
          <p className="rounded bg-slate-100 p-3 text-sm text-slate-700">
            The AI audience is listening silently. Nothing will speak or interrupt you, and pauses will not end the recording. Click{' '}
            <b>End Presentation</b> when you have finished.
          </p>
        )}

        {recordingNow && !runFixture && recorder.failure && (
          <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-800">
            {recorder.failure} Click End Presentation to keep what was recorded so far, then record again if needed.
          </p>
        )}

        {showCapWarning && (
          <p role="alert" className="rounded border border-amber-400 bg-amber-50 p-3 text-sm font-medium text-amber-900">
            Safety limit: the recording stops automatically at {formatClock(RECORDING_CAP_MS)}. About {formatClock(Math.max(0, remaining))} left. Finish
            up and click End Presentation.
          </p>
        )}

        {(phase === 'ready' || phase === 'requesting') && (
          <div className="space-y-2">
            <Btn onClick={() => void startRecording()} disabled={busy}>
              Start recording
            </Btn>
            {fixtureMode && <p className="text-sm text-purple-800">Fixture mode: no microphone is used and the synthetic transcript is shown at the end.</p>}
          </div>
        )}

        {phase === 'mic-error' && (
          <div role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p>{message}</p>
            <p>If you blocked the microphone, click the camera or lock icon in Chrome's address bar, allow the microphone, then try again.</p>
            <Btn onClick={() => void startRecording()}>Try again</Btn>
          </div>
        )}

        {recordingNow && (
          <Btn variant="danger" className="w-full py-3 text-lg" onClick={() => void endPresentation('button')}>
            End Presentation
          </Btn>
        )}

        {phase === 'capped' && (
          <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p>The recording reached the 20-minute safety limit and stopped. Your recording is kept. Transcribe it to continue.</p>
            <Btn onClick={() => void transcribe(recording, durationMs, runFixture)}>Transcribe recording</Btn>
          </div>
        )}

        {phase === 'transcribing' && <p className="rounded bg-amber-50 p-3 text-amber-900">Transcribing… this can take a little while for a long talk.</p>}

        {phase === 'transcribe-error' && (
          <div role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p>Transcription failed: {message}</p>
            {recording && (
              <p>
                Your recording is still in memory ({(recording.bytes / 1024).toFixed(0)} KB, {formatClock(recording.durationMs)}). Retry uses the same
                recording.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => void transcribe(recording, durationMs, runFixture)}>Retry</Btn>
              <Btn variant="plain" onClick={recordAgain}>
                Record again
              </Btn>
            </div>
          </div>
        )}

        {phase === 'empty' && (
          <div role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p>{message}</p>
            <Btn onClick={recordAgain}>Record again</Btn>
          </div>
        )}
      </section>

      {phase === 'done' && result && (
        <section className="space-y-3 rounded-lg border border-green-300 bg-white p-5">
          <h2 className="text-lg font-semibold text-green-800">Transcript ready</h2>
          {result.fixture && (
            <p className="rounded bg-purple-50 p-2 text-sm text-purple-900">
              Synthetic fixture transcript. Duration and pace use the fixture's {formatClock(result.durationMs)}, not a real recording.
            </p>
          )}
          <dl className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded bg-slate-100 p-2">
              <dt className="text-xs text-slate-500">Words</dt>
              <dd className="text-xl font-semibold">{result.wordCount}</dd>
            </div>
            <div className="rounded bg-slate-100 p-2">
              <dt className="text-xs text-slate-500">Duration</dt>
              <dd className="text-xl font-semibold">{formatClock(result.durationMs)}</dd>
            </div>
            <div className="rounded bg-slate-100 p-2">
              <dt className="text-xs text-slate-500">Average pace</dt>
              <dd className="text-xl font-semibold">{result.wordsPerMinute === null ? '—' : `${result.wordsPerMinute} wpm`}</dd>
            </div>
          </dl>
          <p className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3 text-slate-800">{result.transcript}</p>
          <div className="space-y-1">
            <Btn disabled={result.transcript.trim().length === 0} className="w-full" onClick={onContinue}>
              Continue to Q&amp;A
            </Btn>
            <p className="text-center text-sm text-slate-500">
              The AI audience will ask questions out loud. You will need your microphone again, and headphones help.
            </p>
          </div>
        </section>
      )}
    </main>
  )
}
