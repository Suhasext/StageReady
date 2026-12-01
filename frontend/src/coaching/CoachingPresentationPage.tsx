import { useState } from 'react'
import { presentationTitle } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import { Btn } from '../shared/Btn'
import { SimulationPanel } from './SimulationPanel'
import { SlideViewer } from './SlideViewer'
import { useCoachingSimulation } from './useCoachingSimulation'

/**
 * Presentation page for Live coaching, build step 2: the slide viewer plus, in fixture mode only, a simulation panel
 * that shows when the coach would speak. It does not record, transcribe, call any service or play audio, so it uses no credits.
 * Silent mode keeps using PresentationPage, which this file does not touch.
 */
export function CoachingPresentationPage({ setup, fixtureMode, onBack }: { setup: SetupData; fixtureMode: boolean; onBack: () => void }) {
  const [index, setIndex] = useState(0)
  const simulation = useCoachingSimulation(1)

  const changeSlide = (next: number) => {
    setIndex(next)
    simulation.slideChanged(next + 1)
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">Live coaching</p>
          <h1 className="text-2xl font-bold text-slate-900">{presentationTitle(setup.pdf.fileName)}</h1>
        </div>
        <Btn variant="plain" onClick={onBack}>
          Back to setup
        </Btn>
      </header>

      <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Build step 2: this page shows your slides. Nothing is recorded, nothing is sent anywhere, and there is no real feedback yet.
        {fixtureMode ? ' The simulation panel below shows when the coach would speak, using made-up speech.' : ' Turn on fixture mode to try the simulation.'} Your PDF stays in
        this browser tab.
      </p>

      <SlideViewer pdf={setup.pdf} index={index} onIndexChange={changeSlide} />

      {fixtureMode && <SimulationPanel sim={simulation} onReset={() => simulation.reset(index + 1)} />}
    </main>
  )
}
