import { useEffect, useState } from 'react'
import { PERSONA_CARDS, type Persona } from '../setup/personas'
import { Btn } from '../shared/Btn'
import { displayTitle } from '../shared/displayTitle'
import type { Category, CategoryKey, CoachingChange, EvaluateResponse, LiveCoachingSection } from './api'

export type ReportState =
  | { status: 'loading'; attempt: number; startedAt: number }
  | { status: 'error'; code: string; message: string; diagnostics?: unknown }
  | { status: 'done'; data: EvaluateResponse }

/** After this long the page explains that the backend may be waiting for a busy Gemini. */
const SLOW_NOTICE_MS = 15_000

/**
 * The status while the report is being made. The backend answers in one response, so the page cannot see Gemini being
 * busy while it happens. It shows the elapsed time and, after a while, says what the backend does in that case.
 */
function ReportProgress({ attempt, startedAt }: { attempt: number; startedAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000))
  return (
    <div role="status" data-testid="report-progress" className="card alt tilt-none space-y-1">
      <p className="hand text-2xl">
        {attempt > 1 ? `Retrying the report (attempt ${attempt})` : 'Generating report'}… <span className="mono text-lg">{elapsed} s</span>
      </p>
      <p className="t-pencil text-sm">Gemini reads your slides and both transcripts. A long session can take a few minutes.</p>
      {now - startedAt >= SLOW_NOTICE_MS && (
        <p className="text-sm">
          Still working. If Gemini is slow or busy, the backend waits and tries again by itself, all within one time limit of about 4.5 minutes. This page cannot
          see those retries while they happen; it reports them when the report arrives.
        </p>
      )}
    </div>
  )
}

const CHANGE_LABEL: Record<CoachingChange, string> = {
  improved: 'Improved',
  no_change: 'No clear change',
  worse: 'Got worse',
  not_enough_data: 'Not enough data',
}

/**
 * The numbers behind one report run: input sizes, the model, and each attempt's time and outcome. Counts and timings only, never your words.
 * Copy it into a message when a report is slow or fails.
 */
function RunDetails({ title, payload }: { title: string; payload: unknown }) {
  const [copied, setCopied] = useState(false)
  const text = JSON.stringify(payload, null, 2)
  return (
    <details className="text-sm" data-testid="report-details">
      <summary className="t-rust cursor-pointer font-semibold">{title}</summary>
      <p className="t-pencil mt-1 text-xs">Sizes, token counts and timings only. No transcript, slide or background text is included.</p>
      <pre className="mt-2 max-h-72 overflow-auto rounded border border-[var(--ink)] bg-[var(--paper)] p-3 text-xs" tabIndex={0}>
        {text}
      </pre>
      <Btn
        variant="plain"
        size="sm"
        className="mt-2"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }}
      >
        {copied ? 'Copied' : 'Copy details'}
      </Btn>
    </details>
  )
}

function LiveCoachingCard({ section }: { section: LiveCoachingSection }) {
  return (
    <section aria-label="Live coaching" data-testid="live-coaching-section" className="card alt space-y-3">
      <header className="space-y-1">
        <h2>Live coaching</h2>
        <p className="t-pencil text-xs">From the comments the live coach gave during your presentation. Not scored, and not part of the overall score.</p>
      </header>
      <p>{section.summary}</p>
      {section.flagged.length > 0 && (
        <div>
          <h3 className="text-sm">What the coach flagged</h3>
          <ul className="list-disc space-y-1 pl-5">
            {section.flagged.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <dl className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ['Pace after feedback', section.paceAfterFeedback],
            ['Clarity after feedback', section.clarityAfterFeedback],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="card small flat">
            <dt className="text-sm font-semibold">
              {label}: {CHANGE_LABEL[value.change]}
            </dt>
            <dd className="t-pencil text-sm">{value.note}</dd>
          </div>
        ))}
      </dl>
      {section.evidence.length > 0 && (
        <ul className="space-y-2">
          {section.evidence.map((e, i) => (
            <li key={i} className="quote">
              “{e}”
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const CATEGORY_NAMES: Record<CategoryKey, string> = {
  content: 'Content',
  clarity: 'Clarity',
  audienceReadiness: 'Audience readiness',
  qaPerformance: 'Q&A performance',
}

/** A score written on the page and circled by hand. */
function ScoreMark({ value, small = false, label }: { value: string; small?: boolean; label: string }) {
  return (
    <p className={`score-circle ${small ? 'sm' : ''}`} aria-label={label}>
      <span className={`hand leading-none ${small ? 'text-3xl' : 'text-5xl'}`}>{value}</span>
      <span className="t-pencil text-xs">/ 10</span>
    </p>
  )
}

function CategoryCard({ name, category }: { name: string; category: Category }) {
  return (
    <article className="card small space-y-2">
      <header className="flex items-center justify-between gap-3">
        <h3 className="hand text-2xl font-normal">{name}</h3>
        <ScoreMark small value={String(category.score)} label={`${name} score ${category.score} out of 10`} />
      </header>
      <p>{category.feedback}</p>
      <ul className="space-y-2">
        {category.evidence.map((e, i) => (
          <li key={i} className="quote">
            “{e}”
          </li>
        ))}
      </ul>
    </article>
  )
}

function ListCard({ title, items, mark }: { title: string; items: string[]; mark: string }) {
  return (
    <section className="card small space-y-2">
      <h2 className="text-2xl">{title}</h2>
      <ul className="space-y-1">
        {items.map((s, i) => (
          <li key={i} className="flex gap-2">
            <span className="hand t-rust text-xl leading-snug" aria-hidden="true">
              {mark}
            </span>
            <span>{s}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReportPage({
  title,
  persona,
  state,
  onRetry,
  onNewSession,
  onBack,
}: {
  title: string
  persona: Persona
  state: ReportState
  onRetry: () => void
  onNewSession: () => void
  onBack: () => void
}) {
  const personaName = PERSONA_CARDS.find((c) => c.id === persona)?.name ?? persona

  return (
    <main className="page max-w-3xl space-y-6">
      <header className="space-y-1">
        <Btn variant="plain" size="sm" onClick={onBack}>
          ← Back to Q&amp;A
        </Btn>
        <p className="eyebrow">Rehearsal scorecard · {displayTitle(title)}</p>
        <h1>Your feedback report</h1>
        <p className="t-pencil">Audience: {personaName}</p>
      </header>

      {state.status === 'loading' && <ReportProgress key={state.startedAt} attempt={state.attempt} startedAt={state.startedAt} />}

      {state.status === 'error' && (
        <div role="alert" data-tone="error" className="callout space-y-2">
          <p className="font-semibold">The report could not be generated, so no report is shown.</p>
          <p>{state.message}</p>
          <p className="text-xs">
            Error code: <code>{state.code}</code>
          </p>
          <p>Your transcripts are still in memory. Retry sends the same session again.</p>
          <RunDetails title="Details" payload={{ error: { code: state.code, message: state.message }, diagnostics: state.diagnostics ?? null }} />
          <Btn onClick={onRetry}>Retry</Btn>
        </div>
      )}

      {state.status === 'done' && <ReportBody data={state.data} />}
      {state.status === 'done' && state.data.meta.diagnostics !== undefined && <RunDetails title="Report timing details" payload={state.data.meta.diagnostics} />}

      {state.status !== 'loading' && (
        <div className="space-y-2 border-t-2 border-dashed border-[var(--ink)] pt-6">
          <Btn size="lg" className="w-full" onClick={onNewSession}>
            Start new session
          </Btn>
          <p className="t-pencil text-center text-sm">Clears this session (slides, transcripts and report) and returns to Setup.</p>
        </div>
      )}
    </main>
  )
}

function ReportBody({ data }: { data: EvaluateResponse }) {
  const { report, meta } = data
  return (
    <>
      {meta.fixture && (
        <p data-tone="fixture" className="callout">
          <b>Synthetic report.</b> Fixture mode used the sample report in <code>/fixtures</code>. Gemini was not called, and the scores say nothing about a real
          presentation.
        </p>
      )}
      {meta.qaSource === 'sdk-fallback' && (
        <p className="callout">The Q&amp;A part is based on the lower-accuracy live transcript, because the final transcript could not be fetched.</p>
      )}
      {(meta.busyRetries ?? 0) > 0 && (
        <p data-testid="busy-note" className="callout">
          Gemini was busy {meta.busyRetries === 1 ? 'once' : `${meta.busyRetries} times`} while making this report. The backend waited and retried, which is why it
          took longer.
        </p>
      )}

      <section className="card alt flex flex-wrap items-center gap-6" aria-label="Overall score">
        <p className="score-circle" aria-label={`Overall score ${report.overallScore.toFixed(1)} out of 10`}>
          <span className="hand text-6xl leading-none">{report.overallScore.toFixed(1)}</span>
          <span className="t-pencil text-sm">/ 10</span>
        </p>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="grade-mark text-2xl">Overall</p>
          <p className="t-pencil text-sm">The average of Content, Clarity, Audience readiness and Q&amp;A performance. Delivery is not scored.</p>
          <p>{report.summary}</p>
        </div>
      </section>

      <section className="stack space-y-5" aria-label="Presentation">
        <h2>Presentation</h2>
        {(['content', 'clarity', 'audienceReadiness'] as const).map((k) => (
          <CategoryCard key={k} name={CATEGORY_NAMES[k]} category={report.categories[k]} />
        ))}
        <article className="card small space-y-1">
          <header className="flex items-baseline justify-between gap-2">
            <h3 className="hand text-2xl font-normal">Delivery</h3>
            <p className="t-pencil text-sm font-semibold">{report.delivery.assessed ? 'Not scored' : 'Not assessed'}</p>
          </header>
          {report.delivery.assessed && report.delivery.wordsPerMinute !== null && <p>Average pace: {report.delivery.wordsPerMinute} words per minute.</p>}
          <p className="t-pencil text-sm">{report.delivery.note}</p>
        </article>
      </section>

      <section className="stack space-y-5" aria-label="Q&A">
        <h2>Q&amp;A</h2>
        <CategoryCard name={CATEGORY_NAMES.qaPerformance} category={report.categories.qaPerformance} />
        {report.qaFeedback.length > 0 ? (
          <ol className="stack space-y-4">
            {report.qaFeedback.map((q, i) => (
              <li key={i} className="sticky space-y-1 !p-4">
                <p className="note-text font-semibold">
                  Q{i + 1}. {q.question}
                </p>
                <p className="text-sm">
                  <b>Your answer:</b> {q.answerSummary}
                </p>
                <p className="text-sm">
                  <b>Assessment:</b> {q.assessment}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="t-pencil text-sm">The audience asked no main questions to assess.</p>
        )}
      </section>

      <div className="stack grid gap-5 sm:grid-cols-2 sm:items-start">
        <ListCard title="Strengths" items={report.strengths} mark="✓" />
        <ListCard title="Weaknesses" items={report.weaknesses} mark="△" />
      </div>

      {report.liveCoaching && <LiveCoachingCard section={report.liveCoaching} />}

      <section className="card space-y-2">
        <h2>Recommendations</h2>
        <ol className="list-decimal space-y-3 pl-6">
          {report.improvements.map((imp, i) => (
            <li key={i}>
              <p className="font-semibold">{imp.action}</p>
              <p className="t-pencil text-sm">{imp.why}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
