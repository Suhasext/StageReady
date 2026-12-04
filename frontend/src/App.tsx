import { useRef, useState } from 'react'
import { CoachingPresentationPage } from './coaching/CoachingPresentationPage'
import { liveCoachingPayload, type CoachingResult } from './coaching/coachingResult'
import CoachLab from './coaching/lab/CoachLab'
import { ApiRequestError } from './feasibility/api'
import FeasibilityPage from './feasibility/FeasibilityPage'
import { FIXTURE_MODE_DEFAULT } from './fixtures'
import { PresentationPage } from './presentation/PresentationPage'
import type { PresentationResult } from './presentation/transcript'
import { QaPage } from './qa/QaPage'
import type { QaResult } from './qa/transcript'
import { evaluateSession } from './report/api'
import { ReportPage, type ReportState } from './report/ReportPage'
import { SetupPage, type SetupData } from './setup/SetupPage'

/** The Milestone 2 voice test page, kept for reference. It can use ElevenLabs credits. */
const LAB_PATH = '/lab'
/** The Live coaching live spike (build step 3). It can use credits, and only when its buttons are clicked. */
const COACH_LAB_PATH = '/coach-lab'

function FixtureToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className={`border-b px-4 py-2 text-sm ${on ? 'border-purple-300 bg-purple-100 text-purple-900' : 'border-slate-200 bg-slate-100 text-slate-700'}`}>
      <label className="mx-auto flex max-w-4xl items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        Fixture mode: replay synthetic test data from <code>/fixtures</code> instead of calling ElevenLabs or Gemini {on ? '(on)' : '(off)'}
      </label>
    </div>
  )
}

export default function App() {
  const [fixtureMode, setFixtureMode] = useState(FIXTURE_MODE_DEFAULT)
  // Session state, held in memory only: setup (slides, description, persona), the presentation transcript, the Q&A transcript and the report.
  const [view, setView] = useState<'setup' | 'presentation' | 'qa' | 'report'>('setup')
  const [setup, setSetup] = useState<SetupData | null>(null)
  const [presentation, setPresentation] = useState<PresentationResult | null>(null)
  const [qaResult, setQaResult] = useState<QaResult | null>(null)
  const [report, setReport] = useState<ReportState | null>(null)
  // Live coaching only: the coaching log and per-slide stats from End Presentation. Null in Silent mode.
  const [coaching, setCoaching] = useState<CoachingResult | null>(null)
  // Changes on every new session, so each page mounts fresh and keeps nothing from the last run.
  const [sessionId, setSessionId] = useState(0)
  // Only the latest report request may update the page. A late answer from an abandoned session is dropped.
  const reportRequest = useRef(0)
  // 1 for the first report request, then 2, 3... for each Retry after an error. Shown on the report page.
  const reportAttempt = useRef(0)

  const generateReport = () => {
    if (!setup || !presentation || !qaResult) return
    const id = ++reportRequest.current
    reportAttempt.current = report?.status === 'error' ? reportAttempt.current + 1 : 1
    setReport({ status: 'loading', attempt: reportAttempt.current, startedAt: Date.now() })
    setView('report')
    evaluateSession({
      persona: setup.persona,
      background: setup.background,
      slides: setup.pdf.slides,
      presentationTranscript: presentation.transcript,
      durationSecs: presentation.durationMs / 1000,
      wordsPerMinute: presentation.wordsPerMinute,
      qaTranscript: qaResult.transcript,
      qaSource: qaResult.source,
      fixture: presentation.fixture || qaResult.fixture,
      // Only a Live coaching session sends the field, so a Silent request is exactly as before.
      ...(setup.mode === 'coaching' && coaching ? { liveCoaching: liveCoachingPayload(coaching) } : {}),
    })
      .then((data) => {
        if (id === reportRequest.current) setReport({ status: 'done', data })
      })
      .catch((err: unknown) => {
        if (id !== reportRequest.current) return
        setReport({
          status: 'error',
          code: err instanceof ApiRequestError ? err.code : 'unknown',
          message: err instanceof Error ? err.message : 'Something went wrong.',
        })
      })
  }

  const startNewSession = () => {
    reportRequest.current += 1
    setSetup(null)
    setPresentation(null)
    setQaResult(null)
    setReport(null)
    setCoaching(null)
    setSessionId((n) => n + 1)
    setView('setup')
  }

  const toggle = <FixtureToggle on={fixtureMode} onChange={setFixtureMode} />

  if (window.location.pathname === COACH_LAB_PATH) {
    return (
      <>
        {toggle}
        <CoachLab fixtureMode={fixtureMode} />
      </>
    )
  }

  if (window.location.pathname === LAB_PATH) {
    return (
      <>
        {toggle}
        <FeasibilityPage fixtureMode={fixtureMode} />
      </>
    )
  }

  if (view === 'report' && setup && presentation && report) {
    return (
      <>
        {toggle}
        <ReportPage key={sessionId} title={presentation.title} persona={setup.persona} state={report} onRetry={generateReport} onNewSession={startNewSession} />
      </>
    )
  }

  if (view === 'qa' && setup && presentation && presentation.transcript.trim()) {
    return (
      <>
        {toggle}
        <QaPage
          key={sessionId}
          setup={setup}
          presentation={presentation}
          fixtureMode={fixtureMode}
          onResult={setQaResult}
          onGenerateReport={generateReport}
        />
      </>
    )
  }

  if (view === 'presentation' && setup && setup.mode === 'coaching') {
    return (
      <>
        {toggle}
        <CoachingPresentationPage
          key={sessionId}
          setup={setup}
          fixtureMode={fixtureMode}
          onBack={() => setView('setup')}
          onResult={(result, coachingResult) => {
            setPresentation(result)
            setCoaching(coachingResult)
          }}
          onContinue={() => {
            setQaResult(null)
            setView('qa')
          }}
        />
      </>
    )
  }

  if (view === 'presentation' && setup) {
    return (
      <>
        {toggle}
        <PresentationPage
          key={sessionId}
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
        key={sessionId}
        initial={setup}
        fixtureMode={fixtureMode}
        onStart={(data) => {
          setSetup(data)
          setPresentation(null)
          setQaResult(null)
          setReport(null)
          setCoaching(null)
          setView('presentation')
        }}
      />
    </>
  )
}
