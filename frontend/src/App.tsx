import { useState } from 'react'
import FeasibilityPage from './feasibility/FeasibilityPage'
import { FIXTURE_MODE_DEFAULT } from './fixtures'
import { PresentationPage } from './presentation/PresentationPage'
import type { PresentationResult } from './presentation/transcript'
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
  // Session state for the next milestones. Held in memory only.
  const [view, setView] = useState<'setup' | 'presentation'>('setup')
  const [setup, setSetup] = useState<SetupData | null>(null)
  // Transcript, duration and pace for Milestone 5. Not read until the Q&A page exists.
  const [_presentation, setPresentation] = useState<PresentationResult | null>(null)

  const toggle = <FixtureToggle on={fixtureMode} onChange={setFixtureMode} />

  if (window.location.pathname === LAB_PATH) {
    return (
      <>
        {toggle}
        <FeasibilityPage fixtureMode={fixtureMode} />
      </>
    )
  }

  if (view === 'presentation' && setup) {
    return (
      <>
        {toggle}
        <PresentationPage setup={setup} fixtureMode={fixtureMode} onResult={setPresentation} />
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
          setView('presentation')
        }}
      />
    </>
  )
}
