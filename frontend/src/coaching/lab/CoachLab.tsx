import { useEffect, useReducer, useRef, useState } from 'react'
import { ApiRequestError, request, transcribeAudio, type TranscribeResult } from '../../feasibility/api'
import { accessHeaders } from '../../shared/accessCode'
import { PdfError, extractPdf, type PdfResult } from '../../setup/pdf'
import { Btn } from '../../shared/Btn'
import { COACHING_SESSION_CAP_SECONDS, FEEDBACK_MAX_WORDS, PACE_TOO_FAST_WPM, PACE_TOO_SLOW_WPM, SPIKE_MAX_LIVE_SECONDS, SPIKE_TEST_LINE } from '../coachingConfig'
import { SlideViewer } from '../SlideViewer'
import { summarizeDelays, type DelaySummary } from './delayStats'
import { LiveSpike } from './liveSpike'
import { computePaceTable } from './paceCompare'
import { summarizeAssignment, type AssignmentRow } from './slideAssignment'
import { alignWords, normalizeWords, type Alignment } from './transcriptDiff'

// The Live coaching spike page (/coach-lab). Every button that uses credits is in the amber box and does nothing until clicked.
// Nothing here is saved: audio, text and slides stay in memory and are gone when the page closes.

interface CoachStatus {
  elevenLabsKey: boolean
  coachVoiceId: boolean
  scribeRealtimeModelId: string
  ttsModelId: string
  ttsOutputFormat: string
  maxTokenSessionSeconds: number
}

interface PlanInfo {
  tier: string | null
  status: string | null
  used: number | null
  limit: number | null
  remaining: number | null
  resetsAt: string | null
}

interface TtsResult {
  status: 'idle' | 'running' | 'done' | 'error'
  error?: string
  clickToHeadersMs?: number
  headersToBodyMs?: number
  clickToPlayingMs?: number
  upstreamMs?: number
  bytes?: number
  audioSeconds?: number
  words?: number
  model?: string
  format?: string
}

type BatchState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'error'; message: string }
  | { status: 'done'; result: TranscribeResult; ms: number }

const fmt = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const werText = (a: Alignment | null) => (a === null || a.wer === null ? '-' : `${(a.wer * 100).toFixed(1)}%`)
const fmtSummary = (s: DelaySummary | null) => (s ? `typical ${s.medianMs} ms, 90th ${s.p90Ms} ms, worst ${s.maxMs} ms (n=${s.count})` : 'no measurements')
const errorText = (err: unknown) => (err instanceof ApiRequestError ? `${err.message} [${err.code}${err.status ? `, HTTP ${err.status}` : ''}]` : err instanceof Error ? err.message : 'Something went wrong.')

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 border-b border-slate-100 py-1 text-sm">
      <dt className="w-64 shrink-0 text-slate-600">{label}</dt>
      <dd className="min-w-0 flex-1 break-words font-mono text-slate-900">{children}</dd>
    </div>
  )
}

export default function CoachLab({ fixtureMode }: { fixtureMode: boolean }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [spike] = useState(() => new LiveSpike(() => rerender()))
  useEffect(() => () => spike.dispose(), [spike])

  const [status, setStatus] = useState<CoachStatus | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [plan, setPlan] = useState<{ info?: PlanInfo; error?: string; busy: boolean }>({ busy: false })
  const [pdf, setPdf] = useState<PdfResult | null>(null)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [echoCancellation, setEchoCancellation] = useState(true)
  const [commitOnChange, setCommitOnChange] = useState(false)
  const [listening, setListening] = useState<'wired headphones' | 'speakers'>('wired headphones')
  const [batch, setBatch] = useState<BatchState>({ status: 'idle' })
  const [tts, setTts] = useState<TtsResult>({ status: 'idle' })
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // Reads which settings exist. It makes no ElevenLabs call, so it is safe on page load.
  useEffect(() => {
    request<CoachStatus>('/api/coach/status').then(setStatus, (err: unknown) => setStatusError(errorText(err)))
  }, [])

  const live = spike.phase === 'live'
  const busy = spike.phase === 'starting' || spike.phase === 'stopping'
  const blocked = fixtureMode

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setPdfError(null)
    try {
      setPdf(await extractPdf(file))
      setIndex(0)
    } catch (err) {
      setPdf(null)
      setPdfError(err instanceof PdfError ? err.message : 'The PDF could not be read.')
    }
  }

  const changeSlide = (next: number) => {
    setIndex(next)
    spike.slideChanged(next + 1)
  }

  const start = () => {
    setBatch({ status: 'idle' })
    void spike.start({ echoCancellation, firstSlide: pdf ? index + 1 : null, commitOnSlideChange: commitOnChange })
  }

  const checkPlan = async () => {
    setPlan({ busy: true })
    try {
      setPlan({ busy: false, info: await request<PlanInfo>('/api/preflight/elevenlabs-credits') })
    } catch (err) {
      setPlan({ busy: false, error: errorText(err) })
    }
  }

  const runBatch = async () => {
    if (!spike.recording) return
    setBatch({ status: 'running' })
    const t0 = performance.now()
    try {
      const result = await transcribeAudio(spike.recording.blob)
      setBatch({ status: 'done', result, ms: Math.round(performance.now() - t0) })
    } catch (err) {
      setBatch({ status: 'error', message: errorText(err) })
    }
  }

  const speak = async () => {
    setTts({ status: 'running' })
    const t0 = performance.now()
    try {
      const res = await fetch('/api/coach/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...accessHeaders() },
        body: JSON.stringify({ text: SPIKE_TEST_LINE, maxFeedbackWords: FEEDBACK_MAX_WORDS }),
      })
      const tHeaders = performance.now()
      if (!res.ok) {
        let message = `HTTP ${res.status}`
        try {
          const body = (await res.json()) as { error?: { code?: string; message?: string; detail?: string } }
          message = `${body.error?.message ?? message} [${body.error?.code ?? 'error'}, HTTP ${res.status}]${body.error?.detail ? ` ${body.error.detail}` : ''}`
        } catch {
          // keep the status line
        }
        setTts({ status: 'error', error: message })
        return
      }
      const blob = await res.blob()
      const tBody = performance.now()
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audioRef.current = audio
      audio.addEventListener(
        'playing',
        () => {
          spike.markCoachStart()
          setTts((prev) => ({ ...prev, clickToPlayingMs: Math.round(performance.now() - t0), audioSeconds: Number.isFinite(audio.duration) ? audio.duration : undefined }))
        },
        { once: true },
      )
      const finish = () => {
        spike.markCoachEnd()
        URL.revokeObjectURL(url)
      }
      audio.addEventListener('ended', finish, { once: true })
      audio.addEventListener('error', finish, { once: true })
      setTts({
        status: 'done',
        clickToHeadersMs: Math.round(tHeaders - t0),
        headersToBodyMs: Math.round(tBody - tHeaders),
        upstreamMs: Number(res.headers.get('X-Upstream-Ms')) || undefined,
        bytes: blob.size,
        words: Number(res.headers.get('X-Words')) || undefined,
        model: res.headers.get('X-Tts-Model') ?? undefined,
        format: res.headers.get('X-Tts-Format') ?? undefined,
      })
      await audio.play()
    } catch (err) {
      setTts({ status: 'error', error: errorText(err) })
    }
  }

  const liveText = spike.committedTexts.join(' ')
  // Only computed once the live session is over and the batch result is in, so it does not run while words are arriving.
  const comparison: Alignment | null =
    batch.status === 'done' && spike.phase !== 'live' ? alignWords(normalizeWords(batch.result.text), normalizeWords(liveText)) : null

  const paceRows = computePaceTable(spike.slideChanges, spike.words, spike.elapsedMs)
  const assignEnd = live ? spike.elapsedMs : spike.endMs
  const methods = [
    { key: 'timestamp', title: '1. Word timestamps (committed words)', note: 'Needs timestamps. Known only when the segment is committed.', rows: summarizeAssignment(spike.assignTimestamp, spike.slideChanges, assignEnd, live) },
    { key: 'segment', title: '2. Segment at slide change', note: 'No timestamps. Needs the toggle. A forced commit answers each change.', rows: summarizeAssignment(spike.assignSegment, spike.slideChanges, assignEnd, live) },
    { key: 'arrival', title: '3. Arrival time of partials', note: 'No timestamps. Counts a word when its partial arrives.', rows: summarizeAssignment(spike.assignArrival, spike.slideChanges, assignEnd, live) },
  ]
  const methodTotals = methods.map((m) => {
    const settled = m.rows.filter((r) => r.settleMs !== null)
    return {
      final: m.rows.reduce((n, r) => n + r.final, 0),
      atChange: settled.reduce((n, r) => n + (r.atChange ?? 0), 0),
      settledFinal: settled.reduce((n, r) => n + r.final, 0),
      settle: summarizeDelays(settled.map((r) => r.settleMs ?? 0)),
    }
  })
  const slideNumbers = methods[0]?.rows.map((r) => r.slide) ?? []
  const rowFor = (rows: AssignmentRow[], slide: number) => rows.find((r) => r.slide === slide)
  const forcedToText = summarizeDelays(spike.forced.filter((f) => f.textAtMs !== null).map((f) => (f.textAtMs ?? 0) - f.requestedAtMs))
  const forcedToWords = summarizeDelays(spike.forced.filter((f) => f.timestampsAtMs !== null).map((f) => (f.timestampsAtMs ?? 0) - f.requestedAtMs))
  const gapSummary = spike.timestampGaps.length
    ? `${spike.timestampGaps.map((g) => `${Math.round(g)} ms`).slice(0, 12).join(', ')}${spike.timestampGaps.length > 12 ? ' …' : ''}`
    : 'no pairs'
  const methodLine = (title: string, rows: AssignmentRow[]) =>
    `${title}: ${rows.length ? rows.map((r) => `slide ${r.slide} ${r.final} final / ${r.atChange ?? '-'} at change / settles ${r.settleMs === null ? '-' : `+${(r.settleMs / 1000).toFixed(1)} s`}`).join('; ') : 'no slide data'}`
  const delayOnset = summarizeDelays(spike.onsetToFirstText)
  const delayPartial = summarizeDelays(spike.partialNewWord)
  const delayCommitted = summarizeDelays(spike.committedWord)
  const liveWordCount = normalizeWords(liveText).length

  const summary = [
    `Listening setup: ${listening}; browser echo cancellation ${spike.echoCancellation ? 'on' : 'off'}`,
    `Plan: ${plan.info ? `${plan.info.tier ?? '?'} (${plan.info.status ?? '?'}), ${plan.info.remaining ?? '?'} of ${plan.info.limit ?? '?'} credits left` : plan.error ? `check failed: ${plan.error}` : 'not checked'}`,
    `Live session: ${spike.phase}${spike.error ? ` (${spike.error})` : ''}; model ${spike.modelId ?? '-'}; audio rate ${spike.contextRate ?? '-'} Hz; stopped by ${spike.stopReason ?? '-'}; ${fmt(spike.elapsedMs)} of audio`,
    `Server errors: ${spike.serverErrors.length ? spike.serverErrors.join(' | ') : 'none'}; close: ${spike.closeInfo ?? '-'}`,
    `Events: ${JSON.stringify(spike.counts)}`,
    `Live words (text): ${liveWordCount}; words with timestamps: ${spike.words.length}; partials with word times: ${spike.partialsWithWords}`,
    `Timestamps: first word at ${spike.timestamps.firstStartSec ?? '-'} s, last word ends ${spike.timestamps.lastEndSec ?? '-'} s, audio sent ${(spike.audioSentMs / 1000).toFixed(1)} s, increasing across segments: ${spike.timestamps.monotonic === null ? 'unknown' : spike.timestamps.monotonic ? 'yes' : `NO (${spike.timestamps.segmentWarnings} segments)`}`,
    `Delay, start of speaking to first text: ${fmtSummary(delayOnset)} (onsets ${spike.onsets})`,
    `Delay, newest word in a partial: ${fmtSummary(delayPartial)}`,
    `Delay, word end to committed text: ${fmtSummary(delayCommitted)}`,
    `Stop handling: ${spike.tail ? `pending text ${spike.tail.pendingPartial.split(/\s+/).filter(Boolean).length} words; commit() ${spike.tail.commitCalled ? 'called' : `failed (${spike.tail.commitError})`}; committed after stop: ${spike.tail.committedAfterStop} after ${spike.tail.waitedMs} ms (${normalizeWords(spike.tail.textAfterStop).length} words)` : 'not run'}`,
    `Recording: ${spike.recording ? `${spike.recording.mimeType}, ${(spike.recording.bytes / 1024).toFixed(0)} KB, ${fmt(spike.recording.durationMs)}` : 'none'}; microphone tracks ended after stop: ${spike.tracksEnded ?? 'unknown'}`,
    `Batch: ${batch.status === 'done' ? `${normalizeWords(batch.result.text).length} words in ${batch.ms} ms; live ${comparison?.hypWords ?? '-'} words; matches ${comparison?.matches ?? '-'}, substitutions ${comparison?.substitutions ?? '-'}, missed by live ${comparison?.deletions ?? '-'}, added by live ${comparison?.insertions ?? '-'}, error rate ${werText(comparison)}` : batch.status === 'error' ? `failed: ${batch.message}` : 'not run'}`,
    `Text to speech: ${tts.status === 'done' ? `click to first audio ${tts.clickToPlayingMs ?? '?'} ms; request to response ${tts.clickToHeadersMs} ms (upstream ${tts.upstreamMs ?? '?'} ms), body ${tts.headersToBodyMs} ms; ${tts.bytes} bytes; ${tts.model}; ${tts.format}` : tts.status === 'error' ? `failed: ${tts.error}` : 'not run'}`,
    `Echo while the coach spoke: ${spike.echoWords.length} committed words, ${spike.echoPartials} partial updates${spike.echoWords.length ? `; words: ${spike.echoWords.slice(0, 20).join(' ')}` : ''}`,
    `Pace (time on slide / first-to-last word): ${paceRows.length ? paceRows.map((r) => `slide ${r.slide}: ${r.words} words, ${r.wpmOnSlide === null ? '-' : Math.round(r.wpmOnSlide)} / ${r.wpmSpeaking === null ? '-' : Math.round(r.wpmSpeaking)} wpm`).join('; ') : 'no slide data'}`,
    `Commit on every slide change: ${spike.commitOnSlideChange ? 'ON' : 'off'}; commits sent ${spike.counts['commit_sent'] ?? 0}; errors ${spike.serverErrors.length ? spike.serverErrors.join(' | ') : 'none'}; throttled ${spike.counts['error:commit_throttled'] ?? 0}`,
    `Click on a slide change to committed text: ${fmtSummary(forcedToText)}; to committed words with timestamps: ${fmtSummary(forcedToWords)}`,
    `Timestamps vs text arrival: ${gapSummary}`,
    `Forced commits (slide left: text back after / timestamps back after / words in text): ${spike.forced.length ? spike.forced.map((f) => `${f.slide}: ${f.error ? `ERROR ${f.error}` : f.textAtMs === null ? 'none' : `${f.textAtMs - f.requestedAtMs} ms`} / ${f.timestampsAtMs === null ? 'none' : `${f.timestampsAtMs - f.requestedAtMs} ms`} / ${f.textWords ?? '-'}`).join('; ') : 'none'}`,
    ...methods.map((m, i) => `${methodLine(`Method ${m.title}`, m.rows)}; total ${methodTotals[i]?.final ?? 0} words, known at the change ${methodTotals[i]?.atChange ?? 0} of ${methodTotals[i]?.settledFinal ?? 0}, settle after change: ${fmtSummary(methodTotals[i]?.settle ?? null)}`),
  ].join('\n')

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Live coaching spike (/coach-lab)</h1>
        <p className="text-slate-600">
          Build step 3. Tests live transcription, one microphone for two uses, text to speech, delay and pace on real speech. It is not part of the product.
        </p>
      </header>

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Configuration (no ElevenLabs call)</h2>
        {statusError && <p className="rounded bg-red-50 p-2 text-sm text-red-800">Cannot read the backend status: {statusError}</p>}
        {status && (
          <dl>
            <Row label="ElevenLabs key set">{String(status.elevenLabsKey)}</Row>
            <Row label="ELEVENLABS_COACH_VOICE_ID set">{String(status.coachVoiceId)}</Row>
            <Row label="Scribe Realtime model">{status.scribeRealtimeModelId}</Row>
            <Row label="Text to speech model / format">
              {status.ttsModelId} / {status.ttsOutputFormat}
            </Row>
            <Row label="Limits">
              live transcription {SPIKE_MAX_LIVE_SECONDS} s (token cap = smaller of this and COACHING_SESSION_CAP_SECONDS {COACHING_SESSION_CAP_SECONDS} s)
            </Row>
          </dl>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Btn variant="plain" onClick={() => void checkPlan()} disabled={plan.busy || blocked}>
            Check plan (reads subscription, no credits used)
          </Btn>
          {plan.info && (
            <span className="text-sm text-slate-800">
              Plan {plan.info.tier ?? '?'} ({plan.info.status ?? '?'}): {plan.info.remaining ?? '?'} of {plan.info.limit ?? '?'} credits left
            </span>
          )}
          {plan.error && <span className="text-sm text-red-800">{plan.error}</span>}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-4">
        <h2 className="font-semibold text-amber-900">These buttons use ElevenLabs credits. Nothing runs until you click.</h2>
        {blocked && <p className="rounded bg-purple-100 p-2 text-sm text-purple-900">Fixture mode is on, so every button here is disabled. Turn fixture mode off above to use the spike.</p>}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            Listening setup for this run
            <select value={listening} onChange={(e) => setListening(e.target.value as typeof listening)} className="rounded border border-slate-400 p-1" disabled={live || busy}>
              <option value="wired headphones">Wired headphones</option>
              <option value="speakers">Speakers</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={echoCancellation} onChange={(e) => setEchoCancellation(e.target.checked)} disabled={live || busy} />
            Browser echo cancellation
          </label>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={commitOnChange} onChange={(e) => setCommitOnChange(e.target.checked)} disabled={live || busy} />
            Commit on every slide change
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <Btn className="bg-amber-600 hover:bg-amber-700" onClick={start} disabled={blocked || live || busy}>
            Start live transcription
          </Btn>
          <Btn variant="danger" onClick={() => void spike.stop('user')} disabled={!live}>
            Stop
          </Btn>
          <Btn className="bg-amber-600 hover:bg-amber-700" onClick={() => void runBatch()} disabled={blocked || !spike.recording || batch.status === 'running' || live || busy}>
            Transcribe the recording (batch)
          </Btn>
          <Btn className="bg-amber-600 hover:bg-amber-700" onClick={() => void speak()} disabled={blocked || tts.status === 'running'}>
            Speak test line
          </Btn>
        </div>
        <p className="text-sm text-amber-900">
          State: <b>{spike.phase}</b>
          {live && ` | ${fmt(spike.elapsedMs)} of ${spike.limitSeconds} s`}
          {spike.error && <span className="ml-2 font-semibold text-red-800">STOPPED: {spike.error}</span>}
        </p>
        <p className="text-xs text-amber-900">Test line: “{SPIKE_TEST_LINE}”</p>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Slides (optional, for the per-slide pace)</h2>
        <input type="file" accept=".pdf,application/pdf" aria-label="Choose a PDF" onChange={(e) => void onFile(e.target.files?.[0])} />
        {pdfError && <p className="text-sm text-red-800">{pdfError}</p>}
        {pdf ? <SlideViewer pdf={pdf} index={index} onIndexChange={changeSlide} /> : <p className="text-sm text-slate-600">Choose a PDF to step through slides while you speak. Without one, only the transcript tests run.</p>}
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Per-slide pace from real word times</h3>
          {paceRows.length === 0 ? (
            <p className="text-sm text-slate-600">No data yet. Start live transcription with a PDF loaded, speak, and use Next and Previous.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-slate-600">
                  <th className="py-1">Slide</th>
                  <th>Visits</th>
                  <th>Words</th>
                  <th>Time on slide</th>
                  <th>wpm: time on slide (current definition)</th>
                  <th>First to last word</th>
                  <th>wpm: first to last word</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {paceRows.map((r) => (
                  <tr key={r.slide} className="border-b border-slate-100">
                    <td className="py-1">{r.slide}</td>
                    <td>{r.visits}</td>
                    <td>{r.words}</td>
                    <td>{fmt(r.dwellMs)}</td>
                    <td className={r.wpmOnSlide !== null && (r.wpmOnSlide > PACE_TOO_FAST_WPM || r.wpmOnSlide < PACE_TOO_SLOW_WPM) ? 'font-bold text-rose-700' : ''}>{r.wpmOnSlide === null ? '-' : Math.round(r.wpmOnSlide)}</td>
                    <td>{fmt(r.speakingMs)}</td>
                    <td className={r.wpmSpeaking !== null && (r.wpmSpeaking > PACE_TOO_FAST_WPM || r.wpmSpeaking < PACE_TOO_SLOW_WPM) ? 'font-bold text-rose-700' : ''}>{r.wpmSpeaking === null ? '-' : Math.round(r.wpmSpeaking)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-1 text-xs text-slate-500">
            Red means outside {PACE_TOO_SLOW_WPM} to {PACE_TOO_FAST_WPM} wpm. Both columns come from the same words and slide times. The guardrail tracker produces the first one.
          </p>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Which words belong to which slide: three methods</h2>
        <p className="text-xs text-slate-600">
          Each cell is: final count / known at the moment the slide was left / how long after leaving the count last changed. A settle time of +0.0 s means the
          count was complete at the change. Times are on the audio clock. Commit on every slide change: <b>{spike.commitOnSlideChange ? 'ON' : 'off'}</b> in the last run.
        </p>
        {slideNumbers.length === 0 ? (
          <p className="text-sm text-slate-600">No data yet. Load a PDF, start live transcription, speak, and change slides.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-slate-600">
                <th className="py-1">Slide</th>
                {methods.map((m) => (
                  <th key={m.key} className="pr-2 align-top">
                    {m.title}
                    <span className="block text-xs font-normal text-slate-500">{m.note}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {slideNumbers.map((slide) => (
                <tr key={slide} className="border-b border-slate-100">
                  <td className="py-1">{slide}</td>
                  {methods.map((m) => {
                    const r = rowFor(m.rows, slide)
                    return (
                      <td key={m.key} className="pr-2">
                        {r ? `${r.final} / ${r.atChange ?? '-'} / ${r.settleMs === null ? '-' : `+${(r.settleMs / 1000).toFixed(1)} s`}` : '-'}
                      </td>
                    )
                  })}
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-1">All</td>
                {methodTotals.map((t, i) => (
                  <td key={methods[i]?.key} className="pr-2">
                    {t.final} words; {t.atChange} of {t.settledFinal} known at the change; settle {t.settle ? `typical +${(t.settle.medianMs / 1000).toFixed(1)} s, worst +${(t.settle.maxMs / 1000).toFixed(1)} s` : '-'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        )}
        <dl>
          <Row label="Click on a slide change to committed text">{fmtSummary(forcedToText)}</Row>
          <Row label="Click on a slide change to committed words with timestamps">{fmtSummary(forcedToWords)}</Row>
          <Row label="Commits sent / throttled / other errors">
            {spike.counts['commit_sent'] ?? 0} / {spike.counts['error:commit_throttled'] ?? 0} / {spike.serverErrors.length}
          </Row>
          <Row label="Committed text to its timestamps (positive: timestamps later)">{gapSummary}</Row>
        </dl>
        {spike.forced.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-slate-600">
                <th className="py-1">Forced commit</th>
                <th>Slide left</th>
                <th>Text came back after</th>
                <th>Words with timestamps came back after</th>
                <th>Words in the text</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {spike.forced.map((f, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-1">{i + 1}</td>
                  <td>{f.slide}</td>
                  <td>{f.error ? `ERROR ${f.error}` : f.textAtMs === null ? 'nothing yet' : `${f.textAtMs - f.requestedAtMs} ms`}</td>
                  <td>{f.timestampsAtMs === null ? 'nothing yet' : `${f.timestampsAtMs - f.requestedAtMs} ms`}</td>
                  <td>{f.textWords ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Live transcript</h2>
        <p className="min-h-16 whitespace-pre-wrap rounded bg-slate-50 p-3 text-slate-900">
          {liveText || (live ? 'Speak now…' : 'Nothing yet.')}
          {spike.partial && <span className="text-slate-500"> {spike.partial}</span>}
        </p>
        <p className="text-xs text-slate-500">Dark text is committed. Grey text is the partial that is still changing. Words: {liveWordCount}.</p>
      </section>

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Measurements</h2>
        <dl>
          <Row label="Live session">
            {spike.phase}
            {spike.stopReason ? ` (stopped by ${spike.stopReason})` : ''}
          </Row>
          <Row label="Model / audio rate">
            {spike.modelId ?? '-'} / {spike.contextRate ?? '-'} Hz
          </Row>
          <Row label="session_started config">{spike.sessionConfig ?? '-'}</Row>
          <Row label="Events received">{Object.keys(spike.counts).length ? JSON.stringify(spike.counts) : '-'}</Row>
          <Row label="Server errors / close">
            {spike.serverErrors.length ? spike.serverErrors.join(' | ') : 'none'} / {spike.closeInfo ?? '-'}
          </Row>
          <Row label="Word times">
            first word {spike.timestamps.firstStartSec ?? '-'} s, last word ends {spike.timestamps.lastEndSec ?? '-'} s, audio sent {(spike.audioSentMs / 1000).toFixed(1)} s
          </Row>
          <Row label="Times keep increasing across segments">
            {spike.timestamps.monotonic === null ? 'unknown' : spike.timestamps.monotonic ? 'yes' : `NO in ${spike.timestamps.segmentWarnings} segments: times may restart at each segment`}
          </Row>
          <Row label="Partials that carry word times">{spike.partialsWithWords} of {spike.counts['partial_transcript'] ?? 0}</Row>
          <Row label="Delay: start of speaking to first text">{fmtSummary(delayOnset)}</Row>
          <Row label="Delay: newest word in a partial">{fmtSummary(delayPartial)}</Row>
          <Row label="Delay: word end to committed text">{fmtSummary(delayCommitted)}</Row>
          <Row label="Stop: last segment">
            {spike.tail
              ? `pending text when Stop was clicked: "${spike.tail.pendingPartial}"; commit() ${spike.tail.commitCalled ? 'called' : `failed: ${spike.tail.commitError}`}; committed after stop: ${spike.tail.committedAfterStop} (${spike.tail.waitedMs} ms)${spike.tail.textAfterStop ? `; text: "${spike.tail.textAfterStop}"` : ''}`
              : '-'}
          </Row>
          <Row label="Recording">
            {spike.recording ? `${spike.recording.mimeType}, ${(spike.recording.bytes / 1024).toFixed(0)} KB, ${fmt(spike.recording.durationMs)}` : '-'}
          </Row>
          <Row label="Microphone released after stop">{spike.tracksEnded === null ? '-' : spike.tracksEnded ? 'yes, all tracks ended' : 'NO, a track is still live'}</Row>
        </dl>
      </section>

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Text to speech and echo</h2>
        <dl>
          <Row label="Request">{tts.status}{tts.error ? `: ${tts.error}` : ''}</Row>
          <Row label="Click to first audio (playing)">{tts.clickToPlayingMs ?? '-'} ms</Row>
          <Row label="Click to response / body / ElevenLabs time">
            {tts.clickToHeadersMs ?? '-'} ms / {tts.headersToBodyMs ?? '-'} ms / {tts.upstreamMs ?? '-'} ms
          </Row>
          <Row label="Audio">
            {tts.bytes ?? '-'} bytes, {tts.audioSeconds ? tts.audioSeconds.toFixed(1) : '-'} s, {tts.words ?? '-'} words, {tts.model ?? '-'}, {tts.format ?? '-'}
          </Row>
          <Row label="Echo: committed words heard while the coach spoke">
            {spike.echoWords.length}
            {spike.echoWords.length ? ` (${spike.echoWords.slice(0, 20).join(' ')})` : ''}
          </Row>
          <Row label="Echo: partial updates while the coach spoke">{spike.echoPartials}</Row>
        </dl>
        <p className="text-xs text-slate-500">Echo is only measured while live transcription is running. Speak the test line during a live run, and stay silent while it plays.</p>
      </section>

      {batch.status !== 'idle' && (
        <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
          <h2 className="font-semibold text-slate-800">Live transcript against the batch transcript of the same recording</h2>
          {batch.status === 'running' && <p className="text-sm text-slate-700">Transcribing the recording…</p>}
          {batch.status === 'error' && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{batch.message}</p>}
          {batch.status === 'done' && comparison && (
            <>
              <dl>
                <Row label="Words">
                  batch {comparison.refWords} (Scribe reports {batch.result.words.filter((w) => w.type === 'word').length}), live {comparison.hypWords}, difference {comparison.hypWords - comparison.refWords}
                </Row>
                <Row label="Matching words">{comparison.matches}</Row>
                <Row label="Changed / missed by live / added by live">
                  {comparison.substitutions} / {comparison.deletions} / {comparison.insertions}
                </Row>
                <Row label="Difference rate against batch">{werText(comparison)}</Row>
                <Row label="Batch time">{batch.ms} ms for {fmt(spike.recording?.durationMs ?? 0)} of audio</Row>
              </dl>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold">Batch (reference)</h3>
                  <p className="max-h-72 overflow-auto rounded bg-slate-50 p-2 text-sm leading-6">
                    {comparison.ops
                      .filter((o) => o.ref !== undefined)
                      .map((o, i) => (
                        <span key={i} className={o.kind === 'match' ? '' : o.kind === 'sub' ? 'bg-amber-200' : 'bg-rose-200'}>
                          {o.ref}{' '}
                        </span>
                      ))}
                  </p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Live</h3>
                  <p className="max-h-72 overflow-auto rounded bg-slate-50 p-2 text-sm leading-6">
                    {comparison.ops
                      .filter((o) => o.hyp !== undefined)
                      .map((o, i) => (
                        <span key={i} className={o.kind === 'match' ? '' : o.kind === 'sub' ? 'bg-amber-200' : 'bg-emerald-200'}>
                          {o.hyp}{' '}
                        </span>
                      ))}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">Yellow: a different word. Red (batch only): live missed it. Green (live only): live added it. Case, punctuation and bracketed sounds are ignored.</p>
            </>
          )}
        </section>
      )}

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="font-semibold text-slate-800">Results summary (select and copy this block)</h2>
        <pre className="whitespace-pre-wrap rounded bg-slate-900 p-3 text-xs text-slate-100">{summary}</pre>
        <p className="text-xs text-slate-500">It holds numbers and settings. The only transcript words in it are the words heard while the coach spoke (at most 20).</p>
      </section>
    </main>
  )
}
