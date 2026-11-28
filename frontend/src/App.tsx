import { useState } from 'react'
import FeasibilityPage from './feasibility/FeasibilityPage'
import { FIXTURE_MODE_DEFAULT } from './fixtures'
import { PresentationPage } from './presentation/PresentationPage'
import type { PresentationResult } from './presentation/transcript'
import { QaPage } from './qa/QaPage'
import type { QaResult } from './qa/transcript'
import { SetupPage, type SetupData } from './setup/SetupPage'

/** The Milestone 2 voice test page, kept for reference. It can use ElevenLabs credits. */
const LAB_PATH = '/lab'

function FixtureToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className={`border-b px-4 py-2 text-sm ${on ? 'border-purple-300 bg-purple-100 text-purple-900' : 'border-slate-200 bg-slate-100 text-slate-700'}`}>
      <label className="mx-auto flex max-w-4xl items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        Fixture mode: replay synthetic test data from <code>/fixtures</code> instead of calling ElevenLabs {on ? '(on)' : '(off)'}
      </label>
    </div>
  )
}

export default function App() {
  const [fixtureMode, setFixtureMode] = useState(FIXTURE_MODE_DEFAULT)
  // Session state, held in memory only: setup (slides, description, persona), the presentation transcript and the Q&A transcript.
  const [view, setView] = useState<'setup' | 'presentation' | 'qa'>('setup')
  const [setup, setSetup] = useState<SetupData | null>(null)
  const [presentation, setPresentation] = useState<PresentationResult | null>(null)
  // The Q&A transcript, duration and turn count for Milestone 6. Not read until the report page exists.
  const [_qaResult, setQaResult] = useState<QaResult | null>(null)

  const toggle = <FixtureToggle on={fixtureMode} onChange={setFixtureMode} />

  if (window.location.pathname === LAB_PATH) {
    return (
      <>
        {toggle}
        <FeasibilityPage fixtureMode={fixtureMode} />
      </>
    )
  }

  if (view === 'qa' && setup && presentation && presentation.transcript.trim()) {
    return (
      <>
        {toggle}
        <QaPage setup={setup} presentation={presentation} fixtureMode={fixtureMode} onResult={setQaResult} />
      </>
    )
  }

  if (view === 'presentation' && setup) {
    return (
      <>
        {toggle}
        <PresentationPage
          setup={setup}
          fixtureMode={fixtureMode}
          onResult={setPresentation}
          onContinue={() => {
            setQaResult(null)
            setView('qa')
          }}
        />
      </>
    )
  }

  return (
    <>
      {toggle}
      <SetupPage
        initial={setup}
        fixtureMode={fixtureMode}
        onStart={(data) => {
          setSetup(data)
          setPresentation(null)
          setQaResult(null)
          setView('presentation')
        }}
      />
    </>
  )
}
