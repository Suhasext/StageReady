import { useConversationControls, useConversationMode, useConversationStatus } from '@elevenlabs/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { analyzeScribe, type ScribeAnalysis } from './analyze'
import { stripDeliveryTags } from './deliveryTags'
import { FIXTURE_QA_PERSONA, FIXTURE_QA_TURNS, fixtureHistory, fixtureTranscription } from '../fixtures'
import {
  ApiRequestError,
  createAgentSession,
  getConversation,
  getHealth,
  transcribeAudio,
  type Connection,
  type ConversationHistory,
  type Health,
  type Persona,
  type TranscribeResult,
} from './api'
import { SAMPLE_BACKGROUND, SAMPLE_SLIDES, SAMPLE_TRANSCRIPT, padSlides } from './sample'
import { CHECK_KEYS, deriveStatuses, type Answer, type Checks } from './status'
import type { ItemKey, LabStore } from './useLabStore'
import { supportedMimeTypes, useRecorder, type RecordingResult } from '../shared/useRecorder'

const PERSONAS: Persona[] = ['professor', 'investor', 'beginner', 'interviewer']

/** Only one opening mode: first_message overrides are plan-gated and rejected on the ElevenLabs Free plan. */
const OPENING_MODE = 'dashboard-greeting-then-grounded-question'

const GROUNDING_OPTIONS = [
  'not assessed',
  'quoted or named a specific slide or figure',
  'about the deck topic but generic',
  'not related to the slides',
  'no question asked after my reply',
] as const

const MANUAL_CHECKS: [(typeof CHECK_KEYS)[number], string][] = [
  ['agentSpokeFirst', 'The agent spoke first (its dashboard greeting), without me saying anything'],
  ['questionGrounded', 'After I replied to the greeting, the agent asked a first question grounded in the sample slides'],
  ['followUpAsked', 'After I answered, the agent asked a relevant follow-up'],
  ['micWorked', 'The agent heard me (microphone worked after the recording was released)'],
  ['personaMatched', 'The agent behaved like the selected persona'],
  ['noInterruptionDuringRecording', 'Nothing spoke or interrupted while I was recording'],
]

const INITIAL_CHECKS = Object.fromEntries(CHECK_KEYS.map((k) => [k, 'pending'])) as Checks

const STATUS_STYLES = {
  pass: 'bg-green-100 text-green-800',
  fail: 'bg-red-100 text-red-800',
  pending: 'bg-slate-200 text-slate-700',
} as const

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Unknown error')

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-300 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-lg font-semibold text-slate-800">{title}</h2>
      <div className="space-y-3 text-sm text-slate-700">{children}</div>
    </section>
  )
}

function Btn(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`rounded bg-indigo-600 px-3 py-1.5 text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 ${props.className ?? ''}`}
    />
  )
}

export function Lab({ store, fixtureMode }: { store: LabStore; fixtureMode: boolean }) {
  const { startSession, endSession, getInputVolume, getOutputVolume } = useConversationControls()
  const { status, message: statusMessage } = useConversationStatus()
  const { isSpeaking } = useConversationMode()
  const recorder = useRecorder()
  const { isRecording } = recorder

  const [health, setHealth] = useState<Health | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [recording, setRecording] = useState<RecordingResult | null>(null)
  const [transcribe, setTranscribe] = useState<TranscribeResult | null>(null)
  const [history, setHistory] = useState<ConversationHistory | null>(null)
  const [persona, setPersona] = useState<Persona>('professor')
  const [connection, setConnection] = useState<Connection>('websocket')
  const [padChars, setPadChars] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [levels, setLevels] = useState({ input: 0, output: 0, maxInput: 0 })
  const [checks, setChecks] = useState<Checks>(INITIAL_CHECKS)
  const [grounding, setGrounding] = useState<(typeof GROUNDING_OPTIONS)[number]>('not assessed')
  const [groundingNote, setGroundingNote] = useState('')
  const [scribe, setScribe] = useState<ScribeAnalysis | null>(null)
  const [transcriptSource, setTranscriptSource] = useState<'recording' | 'sample' | null>(null)
  const [runPersona, setRunPersona] = useState<Persona | null>(null)
  const recordedErrors = useRef(new WeakSet<object>())

  const { addLog, setSection, clearSections, mark, resetRun, addError, addQaTurn, setConversationId } = store

  const reportError = useCallback(
    (source: string, err: unknown, item?: ItemKey) => {
      if (err instanceof Error) {
        if (recordedErrors.current.has(err)) return
        recordedErrors.current.add(err)
      }
      addError({
        source,
        item,
        code: err instanceof ApiRequestError ? err.code : null,
        status: err instanceof ApiRequestError ? err.status : null,
        message: errorMessage(err),
      })
    },
    [addError],
  )

  /** Runs a step and, if it throws, records the error against a Milestone 2 item before rethrowing. */
  const guard = useCallback(
    async <T,>(item: ItemKey, source: string, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn()
      } catch (err) {
        reportError(source, err, item)
        throw err
      }
    },
    [reportError],
  )

  const checkHealth = useCallback(async () => {
    try {
      setHealth(await getHealth())
      setHealthError(null)
    } catch (err) {
      setHealth(null)
      setHealthError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    void checkHealth()
    setSection('browser', navigator.userAgent)
    setSection('supportedMimeTypes', supportedMimeTypes())
  }, [checkHealth, setSection])

  // Live microphone/speaker levels while connected. A non-zero input level shows the agent has the mic.
  useEffect(() => {
    if (status !== 'connected') return
    const id = window.setInterval(() => {
      const input = getInputVolume()
      const output = getOutputVolume()
      setLevels((prev) => ({ input, output, maxInput: Math.max(prev.maxInput, input) }))
    }, 200)
    return () => window.clearInterval(id)
  }, [status, getInputVolume, getOutputVolume])

  const run = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setError(null)
      setBusy(label)
      try {
        await fn()
      } catch (err) {
        const msg = errorMessage(err)
        setError(msg)
        addLog(`ERROR (${label}): ${msg}`)
        reportError(label, err)
      } finally {
        setBusy(null)
      }
    },
    [addLog, reportError],
  )

  const doTranscribe = useCallback(
    async (rec: RecordingResult): Promise<TranscribeResult> => {
      const t0 = performance.now()
      let result: TranscribeResult
      if (fixtureMode) {
        addLog('Fixture mode: replaying the synthetic presentation transcript. No upload, no Scribe call.')
        await sleep(300)
        result = fixtureTranscription()
      } else {
        addLog(`Uploading ${(rec.bytes / 1024).toFixed(0)} KB (${rec.mimeType}) to /api/transcribe…`)
        result = await guard(2, 'transcribe', () => transcribeAudio(rec.blob))
      }
      const clientMs = performance.now() - t0
      mark('transcribed')
      setTranscribe(result)
      const analysis = analyzeScribe(result.words)
      setScribe(analysis)
      const minutes = rec.durationMs / 60000
      setSection('scribe', {
        model: result.model,
        languageCode: result.languageCode,
        audioDurationSecs: result.audioDurationSecs,
        clientRoundTripMs: Math.round(clientMs),
        backendToScribeMs: result.upstreamMs,
        uploadedMimeType: result.upload.mimeType,
        uploadedBytes: result.upload.bytes,
        fieldsReceived: result.fieldsReceived,
        ...analysis,
        wordsPerMinuteFromRecordedDuration: minutes > 0 ? Math.round(analysis.wordCount / minutes) : null,
      })
      addLog(`Transcript received: ${analysis.wordCount} words in ${secs(clientMs)}.`)
      return result
    },
    [addLog, fixtureMode, guard, mark, setSection],
  )

  const loadFixtureHistory = useCallback(() => {
    const result = fixtureHistory()
    setHistory(result)
    setSection('history', {
      finalStatus: result.status,
      attempts: 0,
      waitedMs: 0,
      turns: result.transcript.length,
      durationSecs: result.durationSecs,
      terminationReason: result.terminationReason,
      overridesRecordedByElevenLabs: result.overridesRecorded,
    })
    addLog(`Fixture mode: loaded the synthetic conversation history (${result.transcript.length} turns). No API call.`)
  }, [addLog, setSection])

  /** Fixture mode: replays the synthetic Q&A as if the agent and the user had spoken. No backend or ElevenLabs call. */
  const replayFixtureQa = useCallback(async () => {
    setRunPersona(FIXTURE_QA_PERSONA)
    addLog(`Fixture mode: replaying the synthetic Q&A (persona "${FIXTURE_QA_PERSONA}"). No agent session is started.`)
    mark('sessionFetched')
    mark('startCalled')
    setSection('agent', { connection: 'none (fixture)', persona: FIXTURE_QA_PERSONA, promptChars: null, padChars: 0 })
    await sleep(300)
    mark('connected')
    setConversationId('fixture')
    for (const turn of FIXTURE_QA_TURNS) {
      await sleep(400)
      addQaTurn({ role: turn.role, message: turn.message })
      if (turn.role === 'agent') {
        mark('firstAgentMessage')
        mark('firstSpeaking')
      }
    }
    mark('qaEnded')
    addLog('Fixture Q&A replay finished.')
    loadFixtureHistory()
  }, [addLog, addQaTurn, loadFixtureHistory, mark, setConversationId, setSection])

  const startQa = useCallback(
    async (transcript: string) => {
      if (isRecording()) throw new Error('End the presentation before starting the Q&A.')
      setHistory(null)
      clearSections(['history', 'agent'])
      setLevels({ input: 0, output: 0, maxInput: 0 })
      setRunPersona(persona)
      mark('sessionRequested')
      if (fixtureMode) {
        await replayFixtureQa()
        return
      }
      const slides = padChars > 0 ? padSlides(SAMPLE_SLIDES, padChars) : SAMPLE_SLIDES
      addLog(`Requesting ${connection} session for persona "${persona}" (system prompt override only, dashboard greeting)…`)
      const session = await createAgentSession({
        persona,
        background: SAMPLE_BACKGROUND,
        slides,
        transcript,
        connection,
      })
      mark('sessionFetched')
      setSection('agent', { connection, persona, promptChars: session.promptChars, padChars })
      addLog(`Session credentials received. Prompt override is ${session.promptChars} characters. Starting voice session…`)
      mark('startCalled')
      if (session.signedUrl) startSession({ signedUrl: session.signedUrl, overrides: session.overrides })
      else if (session.conversationToken) startSession({ conversationToken: session.conversationToken, overrides: session.overrides })
      else throw new Error('The backend returned no connection credentials.')
    },
    [addLog, clearSections, connection, fixtureMode, isRecording, mark, padChars, persona, replayFixtureQa, setSection, startSession],
  )

  const fetchHistory = useCallback(
    async (id: string) => {
      if (fixtureMode) {
        loadFixtureHistory()
        return
      }
      addLog(`Fetching conversation history for ${id}…`)
      const t0 = performance.now()
      let result: ConversationHistory | null = null
      let attempts = 0
      let lastError: unknown = null
      for (; attempts < 10; attempts += 1) {
        try {
          result = await getConversation(id)
          if (result.status === 'done') {
            attempts += 1
            break
          }
          addLog(`History status is "${result.status}". Retrying in 2 s…`)
        } catch (err) {
          lastError = err
          addLog(`History not available yet: ${errorMessage(err)}`)
        }
        await sleep(2000)
      }
      const waitedMs = Math.round(performance.now() - t0)
      if (!result) {
        const err = lastError ?? new Error('Could not retrieve the conversation history after several attempts.')
        reportError('fetch history', err, 6)
        throw err
      }
      setHistory(result)
      setSection('history', {
        finalStatus: result.status,
        attempts,
        waitedMs,
        turns: result.transcript.length,
        durationSecs: result.durationSecs,
        terminationReason: result.terminationReason,
        overridesRecordedByElevenLabs: result.overridesRecorded,
      })
      addLog(`History retrieved: status=${result.status}, ${result.transcript.length} turns, after ${waitedMs} ms.`)
    },
    [addLog, fixtureMode, loadFixtureHistory, reportError, setSection],
  )

  const resetChecks = (keepRecordingCheck: boolean) => {
    setChecks((prev) => ({
      ...INITIAL_CHECKS,
      ...(keepRecordingCheck ? { noInterruptionDuringRecording: prev.noInterruptionDuringRecording } : {}),
    }))
    setGrounding('not assessed')
    setGroundingNote('')
  }

  const onStartRecording = () =>
    run('start recording', async () => {
      resetRun()
      resetChecks(false)
      clearSections(['recording', 'scribe', 'history', 'agent'])
      setRecording(null)
      setTranscribe(null)
      setScribe(null)
      setHistory(null)
      setRunPersona(null)
      setTranscriptSource(null)
      await guard(1, 'start recording', () => recorder.start())
      addLog('Recording started. The agent must stay silent.')
    })

  const onEndPresentation = (continueToQa: boolean) =>
    run('end presentation', async () => {
      mark('endClick')
      const rec = await guard(1, 'stop recording', () => recorder.stop())
      mark('recorderStopped')
      setRecording(rec)
      setSection('recording', {
        recorderMimeType: rec.mimeType,
        bytes: rec.bytes,
        durationMs: rec.durationMs,
        tracksStopped: rec.tracksBefore,
        allTracksEndedAfterStop: rec.tracksEndedAfterStop,
      })
      addLog(`Recorder stopped. Format ${rec.mimeType}. All ${rec.tracksBefore} track(s) ended: ${rec.tracksEndedAfterStop}.`)
      const result = await doTranscribe(rec)
      if (continueToQa) {
        setTranscriptSource('recording')
        await startQa(result.text)
      }
    })

  const onRetryTranscribe = () =>
    run('transcribe', async () => {
      if (!recording) throw new Error('Nothing recorded yet.')
      await doTranscribe(recording)
    })

  const onQaWithTranscript = (source: 'sample' | 'recording') =>
    run('start Q&A', async () => {
      resetRun()
      resetChecks(true)
      const text = source === 'recording' ? transcribe?.text : SAMPLE_TRANSCRIPT
      if (!text) throw new Error('No transcript available yet.')
      setTranscriptSource(source)
      await startQa(text)
    })

  const onEndQa = () =>
    run('end Q&A', async () => {
      const id = store.conversationId
      endSession()
      mark('qaEnded')
      addLog('End Q&A clicked.')
      if (id) await fetchHistory(id)
    })

  const baseline = store.marks.endClick ?? store.marks.sessionRequested
  const baselineLabel = store.marks.endClick ? 'End Presentation click' : 'session request (no recording in this run)'
  const timingRows = useMemo(() => {
    const rows: [string, number | undefined][] = [
      ['Recorder stopped, tracks released', store.marks.recorderStopped],
      ['Transcript received', store.marks.transcribed],
      ['Session credentials received', store.marks.sessionFetched],
      ['SDK connected', store.marks.connected],
      ['First agent message event', store.marks.firstAgentMessage],
      ['Agent starts speaking (audio)', store.marks.firstSpeaking],
    ]
    return rows.map(([label, v]) => ({
      label,
      value: v === undefined || baseline === undefined ? '—' : secs(v - baseline),
    }))
  }, [store.marks, baseline])

  const headline =
    store.marks.firstSpeaking !== undefined && baseline !== undefined ? secs(store.marks.firstSpeaking - baseline) : null

  const connected = status === 'connected'
  const recordingNow = recorder.state === 'recording'
  const disabled = busy !== null

  const runErrors = useMemo(() => store.errors.filter((e) => e.run === store.runId), [store.errors, store.runId])
  const latencySecs =
    store.marks.firstSpeaking !== undefined && baseline !== undefined ? (store.marks.firstSpeaking - baseline) / 1000 : null

  // The dashboard greeting is the agent's first message. Its first question is expected in its second message, after the user's reply.
  const opening = useMemo(() => {
    const agentTurns = store.qa.filter((t) => t.role === 'agent')
    const greeting = agentTurns[0]
    const question = agentTurns[1]
    const reply = greeting ? store.qa.find((t) => t.role === 'user' && t.atMs > greeting.atMs) : undefined
    return { greeting, question, reply }
  }, [store.qa])
  const firstQuestionSecs = opening.question && baseline !== undefined ? (opening.question.atMs - baseline) / 1000 : null

  const statuses = useMemo(() => {
    const derived = deriveStatuses({
        recording,
        scribe,
        errors: runErrors,
        connected: store.marks.connected !== undefined,
        qaEnded: store.marks.qaEnded !== undefined,
        maxInputVolume: levels.maxInput,
        history,
        sdkTurns: store.qa.length,
        latencySecs,
        firstQuestionSecs,
        latencyFromEndClick: store.marks.endClick !== undefined,
        checks,
      })
    // Synthetic data verifies nothing, so fixture mode never reports pass or fail.
    if (!fixtureMode) return derived
    return derived.map((s) => ({ ...s, status: 'pending' as const, detail: `Fixture mode, verifies nothing. Logic would say ${s.status}: ${s.detail}` }))
  }, [recording, scribe, runErrors, store.marks, levels.maxInput, history, store.qa.length, latencySecs, firstQuestionSecs, checks, fixtureMode])

  const resultsJson = useMemo(() => {
    const timings: Record<string, string> = { baseline: baselineLabel }
    for (const r of timingRows) timings[r.label] = r.value
    const { greeting, question, reply } = opening
    timings['First question (agent message 2, includes your reply)'] = firstQuestionSecs === null ? '—' : `${firstQuestionSecs.toFixed(2)} s`
    timings["Time from my reply to the greeting until the agent's first question"] =
      reply && question ? secs(question.atMs - reply.atMs) : '—'
    return JSON.stringify(
      {
        milestone2Status: statuses.map((s) => ({ item: s.item, title: s.title, status: s.status, detail: s.detail })),
        fixtureMode,
        personaUsed: runPersona,
        openingMode: OPENING_MODE,
        firstMessageOverrideSent: false,
        firstQuestion: {
          greetingSpoken: greeting ? stripDeliveryTags(greeting.message) : null,
          yourReply: reply ? stripDeliveryTags(reply.message) : null,
          questionText: question ? stripDeliveryTags(question.message) : null,
          raw: {
            greetingSpoken: greeting?.message ?? null,
            yourReply: reply?.message ?? null,
            questionText: question?.message ?? null,
          },
          relationToSlides: grounding,
          relationNote: groundingNote || null,
        },
        qaTranscriptSource: transcriptSource,
        ...store.results,
        micDuringQa: { maxInputVolume: Number(levels.maxInput.toFixed(3)) },
        timings,
        sdkTranscript: store.qa.map((t) => ({ role: t.role, message: stripDeliveryTags(t.message), rawMessage: t.message })),
        manualChecks: checks,
        errorsSeen: store.errors,
      },
      null,
      2,
    )
  }, [statuses, fixtureMode, runPersona, opening, firstQuestionSecs, grounding, groundingNote, transcriptSource, store.results, store.qa, store.errors, levels.maxInput, timingRows, baselineLabel, checks])

  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">StageReady: Milestone 2 voice feasibility test</h1>
        <p className="text-sm text-slate-600">Throwaway page. Use desktop Chrome, a quiet room, and headphones to avoid the agent hearing itself.</p>
      </header>

      {fixtureMode && (
        <div role="status" className="rounded border-2 border-purple-400 bg-purple-50 p-3 text-sm text-purple-900">
          <b>Fixture mode is on.</b> Transcription, the Q&amp;A and the conversation history are replayed from the synthetic files in{' '}
          <code>/fixtures</code>. No ElevenLabs call is made and no credits are used. Start recording still uses your microphone. Results are synthetic and
          verify nothing.
        </div>
      )}

      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {busy && <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">Working: {busy}…</div>}

      <Section title="Milestone 2 status (updates as you test; copied in the results JSON)">
        <table className="w-full text-left">
          <tbody>
            {statuses.map((s) => (
              <tr key={s.item} className="border-t border-slate-200 align-top">
                <td className="py-1 pr-2 font-semibold">{s.item}</td>
                <td className="py-1 pr-2">
                  <span className={`rounded px-2 py-0.5 text-xs font-bold uppercase ${STATUS_STYLES[s.status]}`}>{s.status}</span>
                </td>
                <td className="py-1">
                  <div className="font-medium">{s.title}</div>
                  <div className="text-xs text-slate-600">{s.detail}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {store.errors.length > 0 && (
          <div className="text-xs text-slate-600">
            Errors seen: {store.errors.map((e) => `${e.code ?? e.source}${e.status ? ` (HTTP ${e.status})` : ''}`).join(', ')}
          </div>
        )}
      </Section>

      <Section title="0. Backend connection">
        {health ? (
          <ul className="list-disc pl-5">
            <li>Backend reachable through the Vite proxy: {health.status}</li>
            <li>ELEVENLABS_API_KEY set: {String(health.configured?.elevenLabsKey ?? 'hidden (access code needed)')}</li>
            <li>ELEVENLABS_AGENT_ID set: {String(health.configured?.elevenLabsAgentId ?? 'hidden (access code needed)')}</li>
          </ul>
        ) : (
          <p className="text-red-700">{healthError ?? 'Checking…'}</p>
        )}
        <Btn onClick={() => void checkHealth()}>Re-check</Btn>
      </Section>

      <Section title="1. Record the presentation (MediaRecorder)">
        <p>Supported formats in this browser: {JSON.stringify(supportedMimeTypes())}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Btn disabled={disabled || recordingNow || connected} onClick={() => void onStartRecording()}>
            Start recording
          </Btn>
          <Btn disabled={disabled || !recordingNow} onClick={() => void onEndPresentation(true)}>
            End Presentation, then transcribe and start Q&amp;A
          </Btn>
          <Btn disabled={disabled || !recordingNow} onClick={() => void onEndPresentation(false)}>
            End Presentation, transcribe only
          </Btn>
        </div>
        <p>
          State: <b>{recorder.state}</b>
          {recordingNow && <span className="ml-2 font-semibold text-red-600">● REC {secs(recorder.elapsedMs)}</span>}
        </p>
        {recording && (
          <div className="space-y-1">
            <p>
              Format <b>{recording.mimeType}</b>, {(recording.bytes / 1024).toFixed(0)} KB, {secs(recording.durationMs)}. All tracks ended after stop:{' '}
              <b>{String(recording.tracksEndedAfterStop)}</b>
            </p>
            <audio controls src={recording.url} className="w-full" />
          </div>
        )}
      </Section>

      <Section title="2. Scribe transcription">
        <Btn disabled={disabled || !recording} onClick={() => void onRetryTranscribe()}>
          Transcribe the recording again
        </Btn>
        {transcribe ? (
          <div className="space-y-1">
            <p>
              Model {transcribe.model}, language {transcribe.languageCode}, audio {transcribe.audioDurationSecs ?? '?'} s, Scribe call {transcribe.upstreamMs} ms.
            </p>
            <p className="rounded bg-slate-100 p-2">{stripDeliveryTags(transcribe.text)}</p>
            <p>Analysis is in the results JSON below (word types, timestamps, filler tokens, pauses, words per minute).</p>
          </div>
        ) : (
          <p className="text-slate-500">No transcript yet.</p>
        )}
      </Section>

      <Section title="3. Voice Q&A with a per-session system prompt override">
        <p className="rounded border border-amber-300 bg-amber-50 p-2">
          Opening: the agent speaks its <b>dashboard first message</b> (a generic greeting). No first-message override is sent, because it is not
          available on the ElevenLabs Free plan. Reply to the greeting; the system prompt tells the agent to ask its first grounded question then.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <label>
            Persona{' '}
            <select className="rounded border p-1" value={persona} onChange={(e) => setPersona(e.target.value as Persona)} disabled={connected}>
              {PERSONAS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Connection{' '}
            <select className="rounded border p-1" value={connection} onChange={(e) => setConnection(e.target.value as Connection)} disabled={connected}>
              <option value="websocket">websocket (signed URL)</option>
              <option value="webrtc">webrtc (conversation token)</option>
            </select>
          </label>
          <label>
            Pad slide text to ~{' '}
            <input
              type="number"
              min={0}
              step={5000}
              className="w-24 rounded border p-1"
              value={padChars}
              onChange={(e) => setPadChars(Math.max(0, Number(e.target.value) || 0))}
              disabled={connected}
            />{' '}
            chars
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Btn disabled={disabled || connected || recordingNow} onClick={() => void onQaWithTranscript('sample')}>
            Start Q&amp;A with the sample transcript
          </Btn>
          <Btn disabled={disabled || connected || recordingNow || !transcribe} onClick={() => void onQaWithTranscript('recording')}>
            Start Q&amp;A with my transcript
          </Btn>
          <Btn disabled={disabled || !connected} onClick={() => void onEndQa()} className="bg-rose-600 hover:bg-rose-700">
            End Q&amp;A
          </Btn>
          <Btn
            disabled={disabled || !store.conversationId || connected}
            onClick={() => void run('fetch history', () => fetchHistory(store.conversationId as string))}
          >
            Fetch conversation history
          </Btn>
        </div>
        <p>
          Status: <b>{status}</b>
          {statusMessage ? ` (${statusMessage})` : ''}
          {connected && <span className="ml-2 font-semibold">{isSpeaking ? '🔊 Agent speaking' : '🎤 Listening, you can answer'}</span>}
        </p>
        {connected && (
          <p>
            Mic input level {levels.input.toFixed(2)} (max {levels.maxInput.toFixed(2)}), agent output level {levels.output.toFixed(2)}
          </p>
        )}

        <div>
          <h3 className="font-semibold">Timing (from {baselineLabel})</h3>
          {headline && <p className="text-base font-semibold text-indigo-700">End Presentation to agent greeting: {headline} (target under about 15 s)</p>}
          <table className="mt-1 text-left">
            <tbody>
              {timingRows.map((r) => (
                <tr key={r.label}>
                  <td className="pr-4">{r.label}</td>
                  <td>{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="font-semibold">Transcript from SDK onMessage callback ({store.qa.length} turns)</h3>
          <ul className="space-y-1">
            {store.qa.map((t, i) => (
              <li key={i}>
                <b>{t.role === 'agent' ? 'Agent' : 'You'}:</b> {stripDeliveryTags(t.message)}
              </li>
            ))}
          </ul>
        </div>

        {history && (
          <div>
            <h3 className="font-semibold">
              Transcript from conversation history API (status {history.status}, {history.transcript.length} turns)
            </h3>
            <p>Overrides recorded by ElevenLabs: {JSON.stringify(history.overridesRecorded)}</p>
            <ul className="space-y-1">
              {history.transcript.map((t, i) => (
                <li key={i}>
                  <b>{t.role === 'agent' ? 'Agent' : 'You'}:</b> {stripDeliveryTags(t.message)}
                  {t.interrupted ? ' (interrupted)' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title="4. Manual observations (set yes or no for what you observed)">
        {MANUAL_CHECKS.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2">
            <select className="rounded border p-1" value={checks[key]} onChange={(e) => setChecks((c) => ({ ...c, [key]: e.target.value as Answer }))}>
              <option value="pending">pending</option>
              <option value="yes">yes</option>
              <option value="no">no</option>
            </select>
            {label}
          </label>
        ))}
        <div className="space-y-1 border-t border-slate-200 pt-2">
          <label className="flex flex-wrap items-center gap-2">
            How the first question (agent's message after your reply to the greeting) related to the slides
            <select className="rounded border p-1" value={grounding} onChange={(e) => setGrounding(e.target.value as (typeof GROUNDING_OPTIONS)[number])}>
              {GROUNDING_OPTIONS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <input
            className="w-full rounded border p-1"
            placeholder="Optional note, for example which slide it referred to"
            value={groundingNote}
            onChange={(e) => setGroundingNote(e.target.value)}
          />
        </div>
      </Section>

      <Section title="5. Results (copy this back)">
        <Btn onClick={() => void navigator.clipboard.writeText(resultsJson)}>Copy results JSON</Btn>
        <pre className="max-h-96 overflow-auto rounded bg-slate-900 p-3 text-xs text-green-200">{resultsJson}</pre>
        <h3 className="font-semibold">Event log</h3>
        <pre className="max-h-64 overflow-auto rounded bg-slate-100 p-3 text-xs">{store.log.join('\n')}</pre>
      </Section>
    </main>
  )
}
