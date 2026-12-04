import { useState } from 'react'
import { formatClock, presentationTitle, type PresentationResult } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import { Btn } from '../shared/Btn'
import { ensureAccessCode } from '../shared/accessCode'
import { displayTitle } from '../shared/displayTitle'
import { useMicOpen, useSessionActivity } from '../shared/sessionActivity'
import { CoachingEndedView } from './CoachingEndedView'
import { CoachingPanel } from './CoachingPanel'
import type { CoachingResult } from './coachingResult'
import type { NoticeCode, StartErrorCode } from './live/liveCoachingController'
import { SlideViewer } from './SlideViewer'
import { useLiveCoaching } from './useLiveCoaching'

// The Live coaching page with real services. All behaviour is in useLiveCoaching. This file holds the layout and the words.

const START_ERROR_TEXT: Record<StartErrorCode, string> = {
  mic_denied: 'Microphone permission was denied. Allow the microphone in the address bar, then click Start presenting again.',
  mic_missing: 'No microphone was found. Connect one, then click Start presenting again.',
  mic_failed: 'The microphone could not be opened. Check that no other app is using it, then try again.',
  audio_rate: 'The browser could not run the audio at the rate the live transcript needs. Use desktop Chrome, or use Silent mode.',
  audio_failed: 'The audio could not be prepared for the live transcript. Reload the page and try again, or use Silent mode.',
  token_failed: 'The live transcript could not be started: the backend could not get access from ElevenLabs. Nothing was recorded.',
  session_failed: 'The live transcript did not start. Nothing was recorded, and the microphone was released.',
  recorder_failed: 'The recorder could not start in this browser. Nothing was recorded. Use desktop Chrome.',
}

const NOTICE_TEXT: Record<NoticeCode, string> = {
  live_dropped:
    'The live transcript stopped, so the coach has stopped listening. Your presentation is still being recorded. Carry on, and click End Presentation when you are done.',
  tts_failed: 'A coaching comment could not be played as audio. Its text is shown below, and coaching continues.',
  cap_reached: 'The live coaching time limit was reached, so the session stopped. Your recording is kept. Transcribe it to continue.',
  recorder_failed: 'The recorder reported an error. What was recorded so far is kept.',
}

interface Props {
  setup: SetupData
  onBack: () => void
  onResult: (presentation: PresentationResult, coaching: CoachingResult) => void
  onContinue: () => void
}

export function LiveCoachingView({ setup, onBack, onResult, onContinue }: Props) {
  const title = presentationTitle(setup.pdf.fileName)
  const { live, coach, actions } = useLiveCoaching(setup, title, onResult)
  const [index, setIndex] = useState(0)
  const [headphones, setHeadphones] = useState(false)
  const latest = coach.decisions[0]
  const phase = live.phase
  const presenting = phase === 'presenting'
  const busy = phase === 'starting' || phase === 'stopping' || phase === 'transcribing'
  // The microphone and live transcript are open, so App asks before the user leaves.
  useSessionActivity(presenting || busy)
  // The microphone is open while starting, presenting and stopping, so UI sounds stay silent.
  useMicOpen(phase === 'starting' || presenting || phase === 'stopping')

  if (phase === 'ready' && live.presentation && live.coaching) {
    return <CoachingEndedView title={title} presentation={live.presentation} coaching={live.coaching} onContinue={onContinue} onBack={onBack} />
  }

  const changeSlide = (next: number) => {
    setIndex(next)
    actions.slideChanged(next + 1)
  }

  const coachState = !presenting
    ? null
    : live.liveStatus === 'down'
      ? 'The coach has stopped listening (the live transcript stopped). Recording continues.'
      : coach.speaking
        ? 'The coach is speaking…'
        : coach.preparing
          ? 'The coach is preparing a comment…'
          : 'The coach is listening.'

  const status = coach.preparing
    ? 'The coach is preparing a comment…'
    : coach.speaking
      ? 'The coach is speaking…'
      : latest
        ? latest.text
        : presenting
          ? 'Speak, move through your slides, or click Coach me on this slide.'
          : 'Coaching starts when you click Start presenting.'

  const micStatus = presenting ? 'On, recording' : phase === 'starting' ? 'Starting…' : phase === 'stopping' ? 'Stopping…' : 'Off'

  return (
    <main className="page space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="eyebrow">Live coaching</p>
          <h1>{displayTitle(title)}</h1>
        </div>
        <Btn variant="plain" size="sm" onClick={onBack}>
          ← Back to Setup
        </Btn>
      </header>

      {(phase === 'idle' || phase === 'failed') && (
        <section className="card alt tilt-none space-y-3" aria-label="Before you start">
          <h2 className="text-2xl">Before you start</h2>
          <p className="text-sm">
            Start presenting turns on your microphone. Your voice is recorded for the Q&amp;A and the report, and transcribed live so the coach can comment. The
            coach speaks short comments aloud. This uses ElevenLabs and Gemini credits. Nothing is saved to disk.
          </p>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="accent-[var(--rust)]" checked={headphones} onChange={(e) => setHeadphones(e.target.checked)} />
            I am wearing headphones
          </label>
          {!headphones && (
            <p data-testid="headphones-warning" className="callout">
              Please wear headphones. Without them the microphone may pick up the coach&apos;s voice. Words heard while the coach speaks are not counted, but this
              has not been tested.
            </p>
          )}
          {phase === 'failed' && live.startError && (
            <p role="alert" data-tone="error" className="callout">
              <b>Could not start.</b> {START_ERROR_TEXT[live.startError.code]}
              {live.startError.detail ? <span className="block text-xs">Details: {live.startError.detail}</span> : null}
            </p>
          )}
          <Btn size="lg" onClick={() => void ensureAccessCode().then((ok) => ok && actions.start(index + 1))}>
            Start presenting
          </Btn>
        </section>
      )}

      {phase === 'starting' && (
        <p role="status" className="callout">
          Starting: opening the microphone and the live transcript…
        </p>
      )}

      {live.notices.map((n) => (
        <p key={n.id} role="alert" data-tone="error" className="callout">
          <b>Notice.</b> {NOTICE_TEXT[n.code]}
          {n.detail ? <span className="block text-xs">Details: {n.detail}</span> : null}
        </p>
      ))}

      <div className="stage">
        <SlideViewer pdf={setup.pdf} index={index} onIndexChange={changeSlide} />

        <aside className="stage-side" aria-label="Timer and coach">
          <section className="card alt small space-y-2">
            {presenting ? (
              <div role="status" data-testid="live-status" className="space-y-1">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="rec-dot" aria-hidden="true" />
                  Presenting
                </p>
                <p className="mono text-4xl" aria-label="Recording time">
                  {formatClock(live.elapsedMs)}
                  <span className="t-pencil ml-2 text-base">/ {formatClock(live.capMs)}</span>
                </p>
                <p className="text-sm">{coachState}</p>
              </div>
            ) : (
              <p className="mono text-4xl" aria-label="Recording time">
                {formatClock(live.elapsedMs)}
                <span className="t-pencil ml-2 text-base">/ {formatClock(live.capMs)}</span>
              </p>
            )}
            <p className="text-sm">
              <b>Microphone:</b> <span className="t-pencil">{micStatus}</span>
            </p>
          </section>

          <CoachingPanel
            option={coach.option}
            onOption={actions.setOption}
            onCoachMe={actions.coachMe}
            coachMeDisabled={!presenting || coach.preparing || coach.speaking || live.liveStatus === 'down'}
            status={status}
            comments={coach.comments}
          />

          {presenting && (
            <div className="space-y-2">
              <Btn variant="danger" size="lg" className="w-full" onClick={actions.end}>
                End Presentation
              </Btn>
              <p className="t-pencil text-center text-xs">
                Live words counted for slides: {live.liveWords}. Words ignored while the coach spoke: {live.echoWords}. Silence never ends the presentation.
              </p>
            </div>
          )}
        </aside>
      </div>

      {phase === 'stopping' && (
        <p role="status" className="callout">
          Ending: finishing the live transcript and the recording…
        </p>
      )}
      {phase === 'transcribing' && (
        <p role="status" className="callout">
          Transcribing your recording…
        </p>
      )}

      {phase === 'capped' && (
        <section role="alert" className="callout space-y-2">
          <p>The recording is kept. Transcribe it to continue to the Q&amp;A.</p>
          <Btn onClick={actions.retryTranscribe}>Transcribe recording</Btn>
        </section>
      )}

      {phase === 'transcribe-error' && (
        <section role="alert" data-tone="error" className="callout space-y-2">
          {live.transcribeError?.code === 'recording_too_large' ? (
            <p>
              <b>Recording too large to upload.</b> {live.transcribeError.message}
            </p>
          ) : (
            <>
              <p>
                <b>Transcription failed.</b> The recording could not be transcribed. Your recording is kept in this tab, so you can retry.
              </p>
              {live.transcribeError && <p className="text-xs">{live.transcribeError.message}</p>}
            </>
          )}
          <div className="flex gap-2">
            {live.transcribeError?.code !== 'recording_too_large' && <Btn onClick={actions.retryTranscribe}>Retry</Btn>}
            <Btn variant="plain" onClick={actions.startOver}>
              Discard and start again
            </Btn>
          </div>
        </section>
      )}

      {phase === 'empty' && (
        <section role="alert" data-tone="error" className="callout space-y-2">
          <p>No speech was found in the recording. Check that the right microphone is selected, then start again.</p>
          <Btn onClick={actions.startOver}>Start again</Btn>
        </section>
      )}
    </main>
  )
}
