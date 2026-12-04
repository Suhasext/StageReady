import { useConversationControls, useConversationMode } from '@elevenlabs/react'
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { ApiRequestError, createAgentSession, getConversation, type AgentSession, type ConversationHistory } from '../feasibility/api'
import { stripDeliveryTags } from '../feasibility/deliveryTags'
import { FIXTURE_QA_TURNS, FIXTURE_SPEED, fixtureHistory } from '../fixtures'
import { formatClock, type PresentationResult } from '../presentation/transcript'
import { PERSONA_CARDS } from '../setup/personas'
import type { SetupData } from '../setup/SetupPage'
import { Btn } from '../shared/Btn'
import { ensureAccessCode } from '../shared/accessCode'
import { displayTitle } from '../shared/displayTitle'
import { useMicOpen, useSessionActivity } from '../shared/sessionActivity'
import { Waveform } from '../shared/Waveform'
import { classifyKnown, fromApiError, fromMicError, fromSdkMessage, MAX_DURATION_CONTEXT, MAX_DURATION_MESSAGE, type QaError } from './errors'
import { HISTORY_POLL_MS, pollHistory } from './history'
import type { SdkHandlers } from './handlers'
import { buildQaResult, speakerLabel, type EndedBy, type LiveTurn, type QaResult } from './transcript'

type Phase =
  | 'ready'
  | 'preflight'
  | 'mic-error'
  | 'requesting'
  | 'connecting'
  | 'start-error'
  | 'live'
  | 'finalizing'
  | 'finalize-error'
  | 'done'

const CONNECT_TIMEOUT_MS = 20_000
const FIXTURE_CONNECT_MS = 900
const FIXTURE_CHARS_PER_SEC = 14

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function ErrorBox({ error, children }: { error: QaError; children?: React.ReactNode }) {
  return (
    <div role="alert" data-tone="error" className="callout space-y-2">
      <p>
        <b>Something went wrong.</b> {error.message}
      </p>
      <p className="text-xs">
        Error code: <code>{error.code}</code>
        {error.detail ? ` · ${error.detail}` : ''}
      </p>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}
export function QaScreen({
  setup,
  presentation,
  fixtureMode,
  handlersRef,
  existing,
  onResult,
  onGenerateReport,
  onBack,
}: {
  setup: SetupData
  presentation: PresentationResult
  fixtureMode: boolean
  handlersRef: MutableRefObject<SdkHandlers>
  onResult: (result: QaResult | null) => void
  onGenerateReport: () => void
  onBack: () => void
  /** A finished Q&A from an earlier visit to this screen. Read once when the screen opens. */
  existing: QaResult | null
}) {
  const { startSession, endSession, getInputVolume } = useConversationControls()
  const { isSpeaking } = useConversationMode()

  const [phase, setPhaseState] = useState<Phase>(existing ? 'done' : 'ready')
  const [error, setError] = useState<QaError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [liveTurns, setLiveTurns] = useState<LiveTurn[]>([])
  const [connectedAt, setConnectedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [durationMs, setDurationMs] = useState(existing?.durationMs ?? 0)
  const [result, setResult] = useState<QaResult | null>(existing)
  const [runFixture, setRunFixture] = useState(existing?.fixture ?? false)
  const [fixtureSpeaking, setFixtureSpeaking] = useState(false)
  const [inputLevel, setInputLevel] = useState(0)

  // Mirrors of state that the SDK callbacks and timers read, so they never see a stale value.
  const phaseRef = useRef<Phase>(existing ? 'done' : 'ready')
  const runActiveRef = useRef(false)
  const runFixtureRef = useRef(false)
  const finishedRef = useRef(false)
  const failedRef = useRef(false)
  const conversationIdRef = useRef<string | null>(null)
  const connectedAtRef = useRef(0)
  const durationRef = useRef(0)
  const endedByRef = useRef<EndedBy>('user')
  const liveTurnsRef = useRef<LiveTurn[]>([])
  const nextIdRef = useRef(0)
  const emittedRef = useRef(0)
  const mountedRef = useRef(true)
  const watchdogRef = useRef<number | null>(null)
  const fixtureTimersRef = useRef<number[]>([])
  const listEndRef = useRef<HTMLDivElement>(null)

  const go = (next: Phase) => {
    phaseRef.current = next
    setPhaseState(next)
  }

  const clearTimers = () => {
    if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current)
    watchdogRef.current = null
    fixtureTimersRef.current.forEach((id) => window.clearTimeout(id))
    fixtureTimersRef.current = []
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current)
      fixtureTimersRef.current.forEach((id) => window.clearTimeout(id))
    }
  }, [])

  const resetRun = () => {
    clearTimers()
    finishedRef.current = false
    failedRef.current = false
    conversationIdRef.current = null
    connectedAtRef.current = 0
    durationRef.current = 0
    liveTurnsRef.current = []
    nextIdRef.current = 0
    emittedRef.current = 0
    setLiveTurns([])
    setError(null)
    setNotice(null)
    setResult(null)
    setDurationMs(0)
    setConnectedAt(0)
    setFixtureSpeaking(false)
    setInputLevel(0)
    onResult(null)
  }

  const failStart = (err: QaError) => {
    if (failedRef.current || finishedRef.current) return
    failedRef.current = true
    runActiveRef.current = false
    clearTimers()
    if (!runFixtureRef.current) {
      try {
        endSession()
      } catch {
        // The session may never have opened.
      }
    }
    setError(err)
    go('start-error')
  }

  const loadHistory = async (): Promise<ConversationHistory> => {
    if (runFixtureRef.current) {
      await sleep(1500 / FIXTURE_SPEED)
      return fixtureHistory(emittedRef.current)
    }
    const id = conversationIdRef.current
    if (!id) throw new ApiRequestError('No conversation id was received from ElevenLabs, so the transcript cannot be fetched.', 'history_failed', null)
    return getConversation(id)
  }

  /** Fetches the final transcript from the history API. The only way out of 'finalizing' that is not an error is 'done'. */
  const finalize = async () => {
    go('finalizing')
    setError(null)
    const outcome = await pollHistory(loadHistory, () => mountedRef.current, { pollMs: runFixtureRef.current ? 0 : HISTORY_POLL_MS })
    if (!mountedRef.current) return
    if (!outcome.ok) {
      setError(outcome.error)
      go('finalize-error')
      return
    }
    const { history } = outcome
    const final = buildQaResult({
      source: runFixtureRef.current ? 'fixture' : 'history',
      turns: history.transcript,
      persona: setup.persona,
      conversationId: conversationIdRef.current,
      endedBy: endedByRef.current,
      durationMs: durationRef.current,
      historyDurationSecs: history.durationSecs,
    })
    if (final.turnCount === 0) {
      setError({ code: 'qa_empty', message: 'The conversation has no spoken turns, so there is nothing to evaluate. Start the Q&A again and answer the questions out loud.' })
      go('finalize-error')
      return
    }
    setResult(final)
    onResult(final)
    go('done')
  }

  /** The single finish path: the End Q&A button, the agent ending the call and a dropped connection all end up here. */
  const finish = async (endedBy: EndedBy) => {
    if (finishedRef.current) return
    finishedRef.current = true
    endedByRef.current = endedBy
    clearTimers()
    const elapsed = connectedAtRef.current ? Date.now() - connectedAtRef.current : 0
    durationRef.current = elapsed
    setDurationMs(elapsed)
    setFixtureSpeaking(false)
    go('finalizing')
    // When the agent or the network ended the call the session is already closed, so only the button needs to end it.
    if (endedBy === 'user' && !runFixtureRef.current) {
      try {
        endSession()
      } catch {
        // Already closed.
      }
    }
    await finalize()
  }

  const acceptLiveTranscript = () => {
    const turns = liveTurnsRef.current.map((t) => ({
      role: t.role,
      message: t.raw,
      interrupted: false,
      timeInCallSecs: null,
    }))
    const fallback = buildQaResult({
      source: 'sdk-fallback',
      turns,
      persona: setup.persona,
      conversationId: conversationIdRef.current,
      endedBy: endedByRef.current,
      durationMs: durationRef.current,
      historyDurationSecs: null,
    })
    setResult(fallback)
    onResult(fallback)
    setError(null)
    go('done')
  }

  // ---- SDK callbacks (also used by the fixture replay, so both modes take the same path) ----
  const handleConnect = ({ conversationId }: { conversationId: string }) => {
    if (phaseRef.current !== 'connecting' || failedRef.current) return
    if (watchdogRef.current !== null) window.clearTimeout(watchdogRef.current)
    watchdogRef.current = null
    conversationIdRef.current = conversationId
    const t = Date.now()
    connectedAtRef.current = t
    setConnectedAt(t)
    setNow(t)
    go('live')
  }

  const handleMessage = ({ message, role }: { message: string; role: 'user' | 'agent' }) => {
    if (!runActiveRef.current) return
    const turn: LiveTurn = { id: nextIdRef.current++, role, raw: message, text: stripDeliveryTags(message) }
    liveTurnsRef.current = [...liveTurnsRef.current, turn]
    setLiveTurns(liveTurnsRef.current)
  }

  const handleDisconnect = (details: { reason: 'error' | 'agent' | 'user'; message?: string; closeReason?: string; contextType?: string }) => {
    // The provider ends the session when this screen unmounts (the user left). Nothing more to do then.
    if (!mountedRef.current) return
    if (finishedRef.current || failedRef.current) return
    const text = [details.message, details.closeReason].filter(Boolean).join(' ')
    if (phaseRef.current === 'connecting' || phaseRef.current === 'requesting') {
      failStart(fromSdkMessage(text, 'connect'))
      return
    }
    if (phaseRef.current !== 'live') return
    if (details.reason === 'agent') {
      const known = classifyKnown(text)
      if (known) setNotice(known.message)
      void finish(known ? 'disconnect' : 'agent')
    } else if (details.reason === 'error') {
      setNotice(details.contextType === MAX_DURATION_CONTEXT ? MAX_DURATION_MESSAGE : fromSdkMessage(text, 'live').message)
      void finish('disconnect')
    } else {
      void finish('user')
    }
  }

  const handleError = (message: string) => {
    if (finishedRef.current || failedRef.current) return
    if (phaseRef.current === 'connecting' || phaseRef.current === 'requesting') {
      failStart(fromSdkMessage(message, 'connect'))
    } else if (phaseRef.current === 'live') {
      // Not always fatal. If the connection is lost, onDisconnect follows and takes the finish path.
      setNotice(fromSdkMessage(message, 'live').message)
    }
  }

  useEffect(() => {
    handlersRef.current = {
      onConnect: handleConnect,
      onDisconnect: (d) =>
        handleDisconnect({
          reason: d.reason,
          message: d.reason === 'error' ? d.message : undefined,
          closeReason: d.reason === 'user' ? undefined : d.closeReason,
          contextType: d.reason === 'user' ? undefined : d.context?.type,
        }),
      onError: handleError,
      onMessage: handleMessage,
    }
  })

  /** Fixture mode: replays the synthetic Q&A on the fixture's own timing through the same callbacks as a real session. */
  const replayFixture = () => {
    const at = (ms: number, fn: () => void) => fixtureTimersRef.current.push(window.setTimeout(fn, ms / FIXTURE_SPEED))
    const startOf = (i: number) => FIXTURE_CONNECT_MS + (FIXTURE_QA_TURNS[i]?.timeInCallSecs ?? i * 6) * 1000
    const speechMs = (text: string) => Math.min(Math.max((text.length / FIXTURE_CHARS_PER_SEC) * 1000, 1500), 14_000)
    at(FIXTURE_CONNECT_MS, () => handlersRef.current.onConnect({ conversationId: 'fixture' }))
    FIXTURE_QA_TURNS.forEach((turn, i) => {
      at(startOf(i), () => {
        emittedRef.current = i + 1
        setFixtureSpeaking(turn.role === 'agent')
        handlersRef.current.onMessage({ message: turn.message, role: turn.role })
      })
      if (turn.role === 'agent') {
        const nextStart = i + 1 < FIXTURE_QA_TURNS.length ? startOf(i + 1) : Infinity
        at(Math.min(startOf(i) + speechMs(turn.message), nextStart), () => setFixtureSpeaking(false))
      }
    })
    const lastIndex = FIXTURE_QA_TURNS.length - 1
    const lastTurn = FIXTURE_QA_TURNS[lastIndex]
    // The synthetic agent says its closing and then ends the conversation, like a real agent that uses the end-call tool.
    at(startOf(lastIndex) + (lastTurn ? speechMs(lastTurn.message) : 0) + 800, () => handlersRef.current.onDisconnect({ reason: 'agent' }))
  }

  const start = async () => {
    resetRun()
    const fixture = fixtureMode
    runFixtureRef.current = fixture
    runActiveRef.current = true
    setRunFixture(fixture)

    if (fixture) {
      go('connecting')
      replayFixture()
      return
    }

    // The demo asks for its access code before the first action that spends credits.
    if (!(await ensureAccessCode())) {
      runActiveRef.current = false
      return
    }

    // The presentation recording must be fully released before the voice session opens the microphone.
    if (presentation.recording && !presentation.recording.tracksReleased) {
      failStart({
        code: 'mic_not_released',
        message:
          'The microphone from the presentation recording was not fully released, so the voice session could fail. Reload the page and record again.',
      })
      return
    }

    go('preflight')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is not available in this browser.')
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true })
      probe.getTracks().forEach((track) => track.stop())
    } catch (err) {
      runActiveRef.current = false
      setError(fromMicError(err))
      go('mic-error')
      return
    }

    go('requesting')
    let session: AgentSession
    try {
      // The backend builds the persona prompt from this context. The frontend never assembles it.
      session = await createAgentSession({
        persona: setup.persona,
        background: setup.background,
        slides: setup.pdf.slides,
        transcript: presentation.transcript,
        connection: 'websocket',
      })
    } catch (err) {
      runActiveRef.current = false
      setError(fromApiError(err))
      go('start-error')
      return
    }
    if (!session.signedUrl) {
      runActiveRef.current = false
      setError({ code: 'agent_session_failed', message: 'The backend returned no connection credentials. Check the backend log and retry.' })
      go('start-error')
      return
    }

    go('connecting')
    watchdogRef.current = window.setTimeout(
      () =>
        failStart({
          code: 'connection_failed',
          message: `The voice connection did not open within ${CONNECT_TIMEOUT_MS / 1000} seconds. Check your internet connection and that no other app or tab is using the microphone, then retry.`,
        }),
      CONNECT_TIMEOUT_MS,
    )
    try {
      startSession({ signedUrl: session.signedUrl, overrides: session.overrides })
    } catch (err) {
      failStart(fromSdkMessage(err instanceof Error ? err.message : '', 'connect'))
    }
  }

  const endQa = () => {
    if (phaseRef.current === 'live') void finish('user')
  }

  const startOver = () => {
    resetRun()
    runActiveRef.current = false
    go('ready')
  }

  // Timer while live.
  useEffect(() => {
    if (phase !== 'live') return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [phase])

  // Microphone level while live (real sessions only).
  useEffect(() => {
    if (phase !== 'live' || runFixture) return
    const id = window.setInterval(() => setInputLevel(getInputVolume()), 200)
    return () => window.clearInterval(id)
  }, [phase, runFixture, getInputVolume])

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: 'nearest' })
  }, [liveTurns.length])

  // ---- Derived display state ----
  const usingFixture = phase === 'ready' ? fixtureMode : runFixture
  const speaking = usingFixture ? fixtureSpeaking : isSpeaking
  const heardAgent = liveTurns.some((t) => t.role === 'agent')
  const waitingForGreeting = phase === 'live' && !speaking && !heardAgent
  const elapsed = phase === 'live' ? Math.max(0, now - connectedAt) : durationMs
  const persona = PERSONA_CARDS.find((c) => c.id === setup.persona)

  // A live voice session (or one starting) is dropped if the user leaves, so App asks first. Fixture replays hold nothing live.
  useSessionActivity(!runFixture && (phase === 'live' || phase === 'preflight' || phase === 'requesting' || phase === 'connecting'))

  // The microphone is open for the voice session, so UI sounds stay silent. Fixture replays use no microphone.
  useMicOpen(!runFixture && (phase === 'live' || phase === 'preflight' || phase === 'requesting' || phase === 'connecting'))

  const connection = (() => {
    switch (phase) {
      case 'live':
        return { tone: 'green' as const, text: 'Live' }
      case 'preflight':
      case 'requesting':
      case 'connecting':
        return { tone: 'amber' as const, text: 'Connecting…' }
      case 'finalizing':
      case 'finalize-error':
      case 'done':
        return { tone: 'grey' as const, text: 'Ended' }
      default:
        return { tone: 'grey' as const, text: 'Not connected' }
    }
  })()

  const micStatus = (() => {
    if (usingFixture) return 'Not used (fixture mode)'
    switch (phase) {
      case 'ready':
        if (presentation.recording && !presentation.recording.tracksReleased) return 'Warning: the presentation recording was not fully released'
        return presentation.recording
          ? 'Off. The presentation recording is released. Chrome may ask for permission when you start.'
          : 'Off. Chrome may ask for permission when you start.'
      case 'preflight':
        return 'Checking microphone permission…'
      case 'mic-error':
        return 'Not available'
      case 'requesting':
      case 'connecting':
        return 'Starting…'
      case 'live':
        return 'On. The AI can hear you.'
      default:
        return 'Off'
    }
  })()

  const canRetryStart = phase === 'start-error' || phase === 'mic-error'
  const fallbackAvailable = phase === 'finalize-error' && liveTurns.length > 0 && error?.code !== 'qa_empty'

  const panelState: 'speaking' | 'listening' | 'thinking' | 'idle' =
    phase === 'live'
      ? waitingForGreeting
        ? 'thinking'
        : speaking
          ? 'speaking'
          : 'listening'
      : phase === 'preflight' || phase === 'requesting' || phase === 'connecting' || phase === 'finalizing'
        ? 'thinking'
        : 'idle'
  const PANEL_LABEL = { speaking: 'AI Speaking', listening: 'Listening', thinking: 'Thinking', idle: phase === 'done' ? 'Q&A finished' : 'Ready' }

  return (
    <main className="page max-w-3xl space-y-6">
      <header className="space-y-1">
        <Btn variant="plain" size="sm" onClick={onBack}>
          ← Back to Stage
        </Btn>
        <p className="eyebrow">Q&amp;A · {displayTitle(presentation.title)}</p>
        <h1>Questions from your audience</h1>
      </header>

      {usingFixture && (
        <p data-tone="fixture" className="callout">
          <b>Fixture mode.</b> A synthetic Q&amp;A is replayed from <code>/fixtures</code>. ElevenLabs is not called, no microphone is used and no credits are
          spent.
        </p>
      )}

      {phase !== 'done' && (
        <p className="callout">
          <b>Use headphones.</b> Without them the microphone can pick up the AI's voice and the AI may answer itself or get interrupted.
        </p>
      )}

      {/* ---------- the AI panelist ---------- */}
      <section className="card alt tilt-none space-y-5" aria-label="AI panelist" style={{ ['--tilt' as string]: '0.4deg' }}>
        <div className="flex flex-wrap items-center gap-5">
          <span className="score-circle sm" aria-hidden="true">
            <span className="hand text-4xl leading-none">{persona?.name.charAt(0) ?? 'A'}</span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Your audience</p>
            <h2 className="text-3xl">{persona?.name ?? setup.persona}</h2>
            {persona && <p className="t-pencil text-sm">{persona.focus}</p>}
          </div>
          <p className="mono text-4xl" aria-label="Q&A time">
            {formatClock(elapsed)}
          </p>
        </div>

        <div aria-live="polite" className="space-y-2 text-center" data-testid="voice-state" data-state={panelState}>
          <p className="badge mx-auto" data-tone={panelState === 'idle' ? undefined : 'live'}>
            {PANEL_LABEL[panelState]}
          </p>
          <Waveform active={panelState === 'speaking'} />
          {phase === 'live' && (
            <>
              {waitingForGreeting ? (
                <p className="hand text-2xl">Waiting for the AI's greeting…</p>
              ) : speaking ? (
                <p className="hand text-2xl">The AI is speaking. Listen.</p>
              ) : (
                <p className="hand text-2xl">Your turn. Answer out loud.</p>
              )}
              <p className="t-pencil text-sm">
                The AI greets you first. Reply to the greeting, then it asks its first question. When it says the Q&amp;A is finished, click End Q&amp;A.
              </p>
            </>
          )}
        </div>

        <div className="space-y-1 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <b>Connection:</b> <span className="badge" data-tone={connection.tone === 'green' ? 'live' : undefined}>{connection.text}</span>
          </p>
          <p>
            <b>Microphone:</b> <span className="t-pencil">{micStatus}</span>
          </p>
          {phase === 'live' && !usingFixture && (
            <div className="flex items-center gap-2" aria-label="Microphone level">
              <span>Level</span>
              <span className="meter w-32">
                <span style={{ width: `${Math.min(100, Math.round(inputLevel * 100))}%` }} />
              </span>
            </div>
          )}
        </div>

        {notice && phase !== 'done' && (
          <p role="status" className="callout">
            {notice}
          </p>
        )}

        {phase === 'ready' && (
          <div className="space-y-2">
            <p className="t-pencil text-sm">
              The AI audience has your {setup.pdf.pageCount} slides, your description and your transcript ({presentation.wordCount} words,{' '}
              {formatClock(presentation.durationMs)}
              {presentation.wordsPerMinute !== null ? `, ${presentation.wordsPerMinute} wpm` : ''}).
            </p>
            <Btn size="lg" onClick={() => void start()}>
              Start Q&amp;A
            </Btn>
            {!fixtureMode && <p className="t-pencil text-sm">This starts a live voice session with ElevenLabs, which uses call minutes from your plan.</p>}
          </div>
        )}

        {(phase === 'preflight' || phase === 'requesting' || phase === 'connecting') && (
          <p role="status" className="callout">
            {phase === 'preflight' && 'Checking microphone permission…'}
            {phase === 'requesting' && 'Preparing your audience…'}
            {phase === 'connecting' && (usingFixture ? 'Connecting (simulated)…' : 'Connecting the voice session…')}
          </p>
        )}

        {phase === 'live' && (
          <Btn variant="danger" size="lg" className="w-full" onClick={endQa}>
            End Q&amp;A
          </Btn>
        )}

        {canRetryStart && error && (
          <ErrorBox error={error}>
            <Btn onClick={() => void start()}>Try again</Btn>
          </ErrorBox>
        )}

        {phase === 'finalizing' && (
          <p role="status" className="callout">
            Finalizing transcript… ElevenLabs needs a few seconds to prepare the final transcript. This waits up to 30 seconds.
          </p>
        )}

        {phase === 'finalize-error' && error && (
          <ErrorBox error={error}>
            {error.code === 'qa_empty' ? (
              <Btn onClick={startOver}>Start Q&amp;A again</Btn>
            ) : (
              <Btn onClick={() => void finalize()}>Retry</Btn>
            )}
            {fallbackAvailable && (
              <Btn variant="plain" onClick={acceptLiveTranscript}>
                Use the live transcript instead (lower accuracy)
              </Btn>
            )}
          </ErrorBox>
        )}
      </section>

      {/* ---------- live transcript log (collapsible) ---------- */}
      {phase !== 'done' && (liveTurns.length > 0 || phase === 'live') && (
        <details open className="card tilt-none">
          <summary className="hand cursor-pointer text-2xl">Live conversation</summary>
          <p className="t-pencil mt-1 text-xs">Shown as it happens. The final transcript replaces this once the call is finalized.</p>
          <ul className="mt-2 max-h-80 space-y-2 overflow-auto">
            {liveTurns.length === 0 && <li className="t-pencil">Nothing said yet.</li>}
            {liveTurns.map((t) => (
              <li key={t.id} className={t.role === 'agent' ? '' : 't-rust'}>
                <b>{t.role === 'agent' ? 'AI audience' : 'You'}:</b> {t.text}
              </li>
            ))}
          </ul>
          <div ref={listEndRef} />
        </details>
      )}

      {/* ---------- finished ---------- */}
      {phase === 'done' && result && (
        <section className="card tilt-none space-y-4" aria-label="Q&A complete">
          <h2 className="text-3xl">Q&amp;A complete</h2>
          {result.source === 'sdk-fallback' && (
            <p role="status" className="callout">
              <b>Lower accuracy.</b> This is the live transcript, not the final ElevenLabs transcript. Lines may be duplicated or missing, and interrupted lines are
              not marked.
            </p>
          )}
          {result.source === 'fixture' && (
            <p data-tone="fixture" className="callout">
              Synthetic fixture transcript. It verifies nothing about the real voice session.
            </p>
          )}
          {result.endedBy === 'disconnect' && (
            <p className="callout">
              The call ended before you clicked End Q&amp;A (the connection was lost or a time limit was reached). This is what was said up to that point.
            </p>
          )}
          <dl className="grid grid-cols-3 gap-3 text-center">
            <div className="card small alt flat">
              <dt className="t-pencil text-xs">Turns</dt>
              <dd className="mono text-xl font-semibold">{result.turnCount}</dd>
              <dd className="t-pencil text-xs">
                {result.presenterTurns} you, {result.audienceTurns} AI
              </dd>
            </div>
            <div className="card small alt flat">
              <dt className="t-pencil text-xs">Duration</dt>
              <dd className="mono text-xl font-semibold">{formatClock(result.durationMs)}</dd>
            </div>
            <div className="card small alt flat">
              <dt className="t-pencil text-xs">Transcript source</dt>
              <dd className="text-sm font-semibold">
                {result.source === 'history' ? 'ElevenLabs history' : result.source === 'fixture' ? 'Fixture' : 'Live (fallback)'}
              </dd>
            </div>
          </dl>
          <details open>
            <summary className="hand cursor-pointer text-2xl">Transcript</summary>
            <ul className="mt-2 max-h-80 space-y-2 overflow-auto rounded border-2 border-[var(--ink)] bg-[var(--note)] p-3">
              {result.turns.map((t, i) => (
                <li key={i} className={t.role === 'agent' ? '' : 't-rust'}>
                  <b>{speakerLabel(t.role) === 'Audience' ? 'AI audience' : 'You'}:</b> {t.text}
                  {t.interrupted && <span className="t-pencil ml-1 text-xs">(interrupted)</span>}
                </li>
              ))}
            </ul>
          </details>
          <div className="space-y-1">
            <Btn size="lg" className="w-full" onClick={onGenerateReport}>
              Generate report
            </Btn>
            <p className="t-pencil text-center text-sm">
              {result.fixture ? 'Fixture mode: the synthetic sample report is shown and Gemini is not called.' : 'Sends your slides and both transcripts to Gemini.'}
            </p>
          </div>
        </section>
      )}
    </main>
  )
}
