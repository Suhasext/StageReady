import { useState } from 'react'
import { fixtureTranscription } from '../fixtures'
import { buildResult, presentationTitle, type PresentationResult } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import { Btn } from '../shared/Btn'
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
  const changed = props.fixtureMode !== fixtureAtOpen
  return (
    <>
      {changed && (
        <p role="status" className="mx-auto mt-4 max-w-5xl rounded border border-slate-300 bg-slate-50 p-2 text-sm text-slate-700">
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
      />
    )
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">Live coaching</p>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        </div>
        <Btn variant="plain" onClick={onBack}>
          Back to setup
        </Btn>
      </header>

      <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Fixture mode: nothing is recorded and nothing is spoken. Speech comes from the simulation panel below, and the comments are fixed fixture text. Your PDF
        stays in this browser tab.
      </p>

      <SlideViewer pdf={setup.pdf} index={index} onIndexChange={changeSlide} />

      <CoachingPanel
        option={session.option}
        onOption={api.setOption}
        onCoachMe={api.coachMe}
        coachMeDisabled={session.pending}
        status={session.pending ? 'The coach is thinking…' : latest ? latest.text : 'No coaching yet. Move through your slides, or click Coach me on this slide.'}
        comments={session.comments}
      />

      <SimulationPanel api={api} onReset={() => api.reset(index + 1)} />

      <div className="mx-auto max-w-4xl">
        <Btn variant="danger" className="w-full py-3 text-lg" onClick={endPresentation}>
          End Presentation
        </Btn>
      </div>
    </main>
  )
}
