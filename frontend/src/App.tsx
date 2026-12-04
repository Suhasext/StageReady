import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CoachingPresentationPage } from './coaching/CoachingPresentationPage'
import { liveCoachingPayload, type CoachingResult } from './coaching/coachingResult'
import { ApiRequestError } from './feasibility/api'
import { FIXTURE_MODE_DEFAULT } from './fixtures'
import { LandingPage } from './landing/LandingPage'
import {
  isViewReachable,
  resolveView,
  STEP_VIEW,
  stepIndex,
  VIEW_HASH,
  VIEW_STEP,
  viewFromHash,
  type Progress,
  type StepKey,
  type View,
} from './navigation'
import { PresentationPage } from './presentation/PresentationPage'
import type { PresentationResult } from './presentation/transcript'
import { QaPage } from './qa/QaPage'
import type { QaResult } from './qa/transcript'
import { evaluateSession } from './report/api'
import { ReportPage, type ReportState } from './report/ReportPage'
import { SAMPLE_DECK_BACKGROUND, sampleDeckPdf, type SetupIntake } from './setup/sampleDeck'
import { EMPTY_DRAFT, type SetupDraft } from './setup/draft'
import { SetupPage, type SetupData } from './setup/SetupPage'
import { AccessCodeDialog } from './shared/AccessCodeDialog'
import { ensureAccessCode } from './shared/accessCode'
import { LABS_ENABLED } from './shared/buildFlags'
import { ConfirmLeave } from './shared/ConfirmLeave'
import { installInkBursts } from './shared/inkBurst'
import { DevDrawer } from './shared/DevDrawer'
import { SessionActivityContext } from './shared/sessionActivity'
import { playPaperFlip, playStageChime } from './shared/sound'
import { TopBar } from './shared/TopBar'

/** The Milestone 2 voice test page, kept for reference. It can use ElevenLabs credits. */
const LAB_PATH = '/lab'
/** The Live coaching live spike (build step 3). It can use credits, and only when its buttons are clicked. */
const COACH_LAB_PATH = '/coach-lab'

// The lab pages exist only where LABS_ENABLED is true (vite dev, or a build with VITE_ENABLE_LABS=true). Elsewhere they are not even bundled.
const CoachLab = __LABS_ENABLED__ ? lazy(() => import('./coaching/lab/CoachLab')) : null
const FeasibilityPage = __LABS_ENABLED__ ? lazy(() => import('./feasibility/FeasibilityPage')) : null

/** How a screen is named in the "Leave this session?" prompt. */
const DESTINATION: Record<View, string> = { landing: 'Home', setup: 'Setup', presentation: 'the Stage', qa: 'Q&A', report: 'the Report' }

const NO_PROGRESS: Progress = { hasSlides: false, hasSetup: false, hasTranscript: false, hasReport: false }

export default function App() {
  const onLabPath = window.location.pathname === LAB_PATH || window.location.pathname === COACH_LAB_PATH
  const isLabPage = LABS_ENABLED && onLabPath
  const [fixtureMode, setFixtureMode] = useState(FIXTURE_MODE_DEFAULT)

  // Which screen is showing. The URL hash mirrors it (#/, #/setup, #/stage, #/qa, #/report), so the browser's Back and
  // Forward buttons work. Nothing is held yet on first load, so a hash that needs earlier steps falls back to one that works.
  const [view, setView] = useState<View>(() => resolveView(viewFromHash(window.location.hash), NO_PROGRESS))
  // The furthest step reached, for the top bar. Later steps unlock only after they have been visited.
  const [maxIndex, setMaxIndex] = useState(() => stepIndex(view))
  // A navigation waiting for the user to confirm, because a recording or voice session is live.
  const [leaveTarget, setLeaveTarget] = useState<View | null>(null)

  // Session state, held in memory only. It lives here, not in the screens, so it survives going back and forth.
  // The Setup form as the user left it (slides, description, audience, mode).
  const [draft, setDraft] = useState<SetupDraft>(EMPTY_DRAFT)
  // The committed setup, made when Start Presentation is clicked.
  const [setup, setSetup] = useState<SetupData | null>(null)
  // What the landing page handed over (a dropped PDF). Setup reads it once when it opens.
  const [intake, setIntake] = useState<SetupIntake | null>(null)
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

  const progress: Progress = {
    hasSlides: draft.pdf !== null || setup !== null,
    hasSetup: setup !== null,
    hasTranscript: presentation !== null && presentation.transcript.trim().length > 0,
    hasReport: report !== null,
  }

  // Latest values for the browser event handlers below, which are registered once.
  const viewRef = useRef(view)
  const progressRef = useRef(progress)
  const activeRef = useRef(false)
  useEffect(() => {
    progressRef.current = progress
  })

  /** A screen reports here while it holds a live recording or voice session. */
  const activity = useMemo(() => ({ setActive: (active: boolean) => void (activeRef.current = active) }), [])

  const applyView = (next: View) => {
    // Paper flip between screens, and the chime when the Stage opens (before any recording starts).
    if (next !== viewRef.current) {
      if (next === 'presentation') playStageChime()
      else playPaperFlip()
    }
    viewRef.current = next
    setView(next)
    setMaxIndex((m) => Math.max(m, stepIndex(next)))
  }

  /** Shows `next` and adds a history entry, so the browser's Back button returns to the screen we came from. */
  const navigate = (next: View) => {
    const hash = VIEW_HASH[next]
    if (next === viewRef.current) window.history.replaceState(null, '', hash)
    else window.history.pushState(null, '', hash)
    applyView(next)
  }

  /** Navigation the user asked for. A missing prerequisite falls back, and a live session asks first. */
  const requestNavigate = (target: View) => {
    const resolved = resolveView(target, progressRef.current)
    if (resolved === viewRef.current) return
    if (activeRef.current) {
      setLeaveTarget(resolved)
      return
    }
    navigate(resolved)
  }

  // Make the first URL match the screen shown, then follow the browser's Back and Forward buttons.
  useEffect(() => {
    if (isLabPage) return
    // A lab URL in a build without the labs shows the normal app, at the home path.
    window.history.replaceState(null, '', (onLabPath ? '/' : '') + VIEW_HASH[viewRef.current])
    const onPopState = () => {
      const resolved = resolveView(viewFromHash(window.location.hash), progressRef.current)
      if (resolved !== viewRef.current && activeRef.current) {
        // A live session cannot be cancelled by the browser button. Put the URL back and ask.
        window.history.pushState(null, '', VIEW_HASH[viewRef.current])
        setLeaveTarget(resolved)
        return
      }
      window.history.replaceState(null, '', VIEW_HASH[resolved])
      if (resolved !== viewRef.current) applyView(resolved)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The click ink-tick bursts for every button and card.
  useEffect(() => installInkBursts(), [])

  // Reloading the page would drop a live recording or voice session, so the browser asks first.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!activeRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  /** Ends the started session and everything built on it. The Setup form is kept. */
  const resetSession = () => {
    reportRequest.current += 1
    setSetup(null)
    setPresentation(null)
    setQaResult(null)
    setReport(null)
    setCoaching(null)
    setMaxIndex(1)
  }

  /** Setup form changes. A different PDF ends the session built on the old one; other edits do not touch it. */
  const updateDraft = (patch: Partial<SetupDraft>) => {
    if ('pdf' in patch && patch.pdf !== draft.pdf) resetSession()
    setDraft((d) => ({ ...d, ...patch }))
  }

  /** The presentation result. Clearing it (a new recording started) also drops what was built on the old one. */
  const handlePresentationResult = (result: PresentationResult | null) => {
    setPresentation(result)
    if (result === null) {
      reportRequest.current += 1
      setQaResult(null)
      setReport(null)
      setCoaching(null)
      setMaxIndex(2)
    }
  }

  const generateReport = () => {
    if (!setup || !presentation || !qaResult) return
    // A fixture report spends no credits and needs no access code. A real one asks for the code first.
    if (presentation.fixture || qaResult.fixture) runReport()
    else void ensureAccessCode().then((ok) => ok && runReport())
  }

  const runReport = () => {
    if (!setup || !presentation || !qaResult) return
    const id = ++reportRequest.current
    reportAttempt.current = report?.status === 'error' ? reportAttempt.current + 1 : 1
    setReport({ status: 'loading', attempt: reportAttempt.current, startedAt: Date.now() })
    navigate('report')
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
        if (id !== reportRequest.current) return
        setReport({ status: 'done', data })
        playStageChime()
      })
      .catch((err: unknown) => {
        if (id !== reportRequest.current) return
        setReport({
          status: 'error',
          code: err instanceof ApiRequestError ? err.code : 'unknown',
          message: err instanceof Error ? err.message : 'Something went wrong.',
          diagnostics: err instanceof ApiRequestError ? err.diagnostics : undefined,
        })
      })
  }

  /** A brand-new rehearsal: the only way, besides Remove on the PDF, to clear the session. */
  const startNewSession = () => {
    resetSession()
    setDraft(EMPTY_DRAFT)
    setIntake(null)
    setSessionId((n) => n + 1)
    navigate('setup')
  }

  const isStepUnlocked = (key: StepKey) => isViewReachable(STEP_VIEW[key], progress, maxIndex)

  /** The top bar, the Dev / Lab drawer and the leave prompt around every screen. `step` is null on the lab pages. */
  const shell = (step: StepKey | null, content: ReactNode) => (
    <SessionActivityContext.Provider value={activity}>
      <TopBar step={step} fixtureMode={fixtureMode} isUnlocked={isStepUnlocked} onStep={(key) => requestNavigate(STEP_VIEW[key])} />
      {content}
      <DevDrawer fixtureMode={fixtureMode} onFixtureChange={setFixtureMode} />
      <AccessCodeDialog />
      {leaveTarget && (
        <ConfirmLeave
          destination={DESTINATION[leaveTarget]}
          onStay={() => setLeaveTarget(null)}
          onLeave={() => {
            const target = leaveTarget
            setLeaveTarget(null)
            navigate(target)
          }}
        />
      )}
    </SessionActivityContext.Provider>
  )

  if (isLabPage && window.location.pathname === COACH_LAB_PATH && CoachLab) {
    return shell(null, <Suspense fallback={<p className="page">Loading…</p>}><CoachLab fixtureMode={fixtureMode} /></Suspense>)
  }

  if (isLabPage && window.location.pathname === LAB_PATH && FeasibilityPage) {
    return shell(null, <Suspense fallback={<p className="page">Loading…</p>}><FeasibilityPage fixtureMode={fixtureMode} /></Suspense>)
  }

  if (view === 'report' && setup && presentation && report) {
    return shell(
      'report',
      <ReportPage
        key={sessionId}
        title={presentation.title}
        persona={setup.persona}
        state={report}
        onRetry={generateReport}
        onNewSession={startNewSession}
        onBack={() => requestNavigate('qa')}
      />,
    )
  }

  if (view === 'qa' && setup && presentation && presentation.transcript.trim()) {
    return shell(
      'qa',
      <QaPage
        key={sessionId}
        setup={setup}
        presentation={presentation}
        fixtureMode={fixtureMode}
        existing={qaResult}
        onResult={setQaResult}
        onGenerateReport={generateReport}
        onBack={() => requestNavigate('presentation')}
      />,
    )
  }

  if (view === 'presentation' && setup && setup.mode === 'coaching') {
    return shell(
      'stage',
      <CoachingPresentationPage
        key={sessionId}
        setup={setup}
        fixtureMode={fixtureMode}
        existing={presentation && coaching ? { presentation, coaching } : null}
        onBack={() => requestNavigate('setup')}
        onResult={(result, coachingResult) => {
          setPresentation(result)
          setCoaching(coachingResult)
        }}
        onContinue={() => navigate('qa')}
      />,
    )
  }

  if (view === 'presentation' && setup) {
    return shell(
      'stage',
      <PresentationPage
        key={sessionId}
        setup={setup}
        fixtureMode={fixtureMode}
        existing={presentation}
        onResult={handlePresentationResult}
        onContinue={() => navigate('qa')}
        onBack={() => requestNavigate('setup')}
      />,
    )
  }

  if (view === 'landing') {
    return shell(
      VIEW_STEP.landing,
      <LandingPage
        onUpload={(file) => {
          setIntake({ kind: 'file', file })
          navigate('setup')
        }}
        onSample={() => {
          updateDraft({ pdf: sampleDeckPdf(), ...(draft.background ? {} : { background: SAMPLE_DECK_BACKGROUND }) })
          navigate('setup')
        }}
      />,
    )
  }

  return shell(
    VIEW_STEP.setup,
    <SetupPage
      key={sessionId}
      draft={draft}
      onDraft={updateDraft}
      intake={intake}
      onIntakeUsed={() => setIntake(null)}
      hasProgress={presentation !== null}
      fixtureMode={fixtureMode}
      onBack={() => requestNavigate('landing')}
      onStart={(data) => {
        reportRequest.current += 1
        setSetup(data)
        setIntake(null)
        setPresentation(null)
        setQaResult(null)
        setReport(null)
        setCoaching(null)
        setMaxIndex(2)
        navigate('presentation')
      }}
    />,
  )
}
