import { useState } from 'react'
import { fixtureTranscription } from '../fixtures'
import { buildResult, formatClock, presentationTitle, type PresentationResult } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import { Btn } from '../shared/Btn'
import { displayTitle } from '../shared/displayTitle'
import { CoachingEndedView } from './CoachingEndedView'
import { CoachingPanel } from './CoachingPanel'
import { buildCoachingPresentation, type CoachingResult } from './coachingResult'
import { LiveCoachingView } from './LiveCoachingView'
import { SimulationPanel } from './SimulationPanel'
import { SlideViewer } from './SlideViewer'
import { useCoachingSession } from './useCoachingSession'

interface PageProps {
  setup: SetupData
  fixtureMode: boolean
  /** The result of an earlier visit to this screen, if the session already finished. Read once when the screen opens. */
  existing: { presentation: PresentationResult; coaching: CoachingResult } | null
  onBack: () => void
  onResult: (presentation: PresentationResult, coaching: CoachingResult) => void
  onContinue: () => void
}

/**
 * The Live coaching presentation page. Fixture mode keeps the step 5 simulation. With fixture mode off it is the real
 * thing: microphone, live transcript for the coach, recording for the Q&A and report. Silent mode keeps using PresentationPage.
 */
export function CoachingPresentationPage(props: PageProps) {
  // The mode is fixed when the page opens. Switching it mid-presentation would drop a live recording.
  const [fixtureAtOpen] = useState(props.fixtureMode)
  const [existing] = useState(props.existing)
  const changed = props.fixtureMode !== fixtureAtOpen
  // Coming back to a finished session shows its summary again, not a fresh start.
  if (existing) {
    return (
      <CoachingEndedView
        title={presentationTitle(props.setup.pdf.fileName)}
        presentation={existing.presentation}
        coaching={existing.coaching}
        onContinue={props.onContinue}
        onBack={props.onBack}
      />
    )
  }
  return (
    <>
      {changed && (
        <p role="status" className="callout mx-auto mt-4 max-w-5xl">
          Fixture mode was switched {props.fixtureMode ? 'on' : 'off'}. This page keeps the mode it opened with, so a recording is never dropped. Go back to setup to use
          the new mode.
        </p>
      )}
      {fixtureAtOpen ? <FixtureCoachingView {...props} /> : <LiveCoachingView {...props} />}
    </>
  )
}

/** Fixture mode: simulated speech, fixed comments, no service call. Unchanged from step 5. */
function FixtureCoachingView({ setup, onBack, onResult, onContinue }: PageProps) {
  const [index, setIndex] = useState(0)
  const api = useCoachingSession(setup, true, 1)
  const { session } = api
  const latest = session.decisions[0]
  const title = presentationTitle(setup.pdf.fileName)
  const [ended, setEnded] = useState<{ presentation: PresentationResult; coaching: CoachingResult; droppedPending: boolean } | null>(null)

  const changeSlide = (next: number) => {
    setIndex(next)
    api.slideChanged(next + 1)
  }

  const endPresentation = () => {
    const droppedPending = session.pending
    const summary = api.end()
    const built = buildCoachingPresentation({ title, summary, fixtureTranscription, build: buildResult })
    setEnded({ ...built, droppedPending })
    onResult(built.presentation, built.coaching)
  }

  if (ended) {
    return (
      <CoachingEndedView
        title={title}
        presentation={ended.presentation}
        coaching={ended.coaching}
        note={ended.droppedPending ? 'One comment was still being prepared when you ended, so it was dropped.' : undefined}
        onContinue={onContinue}
        onBack={onBack}
      />
    )
  }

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

      <p data-tone="fixture" className="callout">
        <b>Fixture mode.</b> Nothing is recorded and nothing is spoken. Speech comes from the simulation panel below, and the comments are fixed fixture text. Your
        PDF stays in this browser tab.
      </p>

      <div className="stage">
        <div className="space-y-6">
          <SlideViewer pdf={setup.pdf} index={index} onIndexChange={changeSlide} />
          <SimulationPanel api={api} onReset={() => api.reset(index + 1)} />
        </div>

        <aside className="stage-side" aria-label="Timer and coach">
          <section className="card alt small space-y-2">
            <p className="mono text-4xl" aria-label="Simulated time">
              {formatClock(api.clockMs)}
            </p>
            <p className="text-sm">
              <b>Microphone:</b> <span className="t-pencil">Not used (fixture mode)</span>
            </p>
          </section>

          <CoachingPanel
            option={session.option}
            onOption={api.setOption}
            onCoachMe={api.coachMe}
            coachMeDisabled={session.pending}
            status={session.pending ? 'The coach is thinking…' : latest ? latest.text : 'No coaching yet. Move through your slides, or click Coach me on this slide.'}
            comments={session.comments}
          />

          <Btn variant="danger" size="lg" onClick={endPresentation}>
            End Presentation
          </Btn>
        </aside>
      </div>
    </main>
  )
}
