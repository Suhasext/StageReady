import { PERSONA_CARDS, type Persona } from '../setup/personas'
import { Btn } from '../shared/Btn'
import type { Category, CategoryKey, EvaluateResponse } from './api'

export type ReportState =
  | { status: 'loading' }
  | { status: 'error'; code: string; message: string }
  | { status: 'done'; data: EvaluateResponse }

const CATEGORY_NAMES: Record<CategoryKey, string> = {
  content: 'Content',
  clarity: 'Clarity',
  audienceReadiness: 'Audience readiness',
  qaPerformance: 'Q&A performance',
}

function CategoryCard({ name, category }: { name: string; category: Category }) {
  return (
    <article className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-slate-900">{name}</h3>
        <p className="font-mono text-xl font-bold text-slate-900">
          {category.score}
          <span className="text-sm text-slate-500"> / 10</span>
        </p>
      </header>
      <p className="text-slate-800">{category.feedback}</p>
      <ul className="space-y-1">
        {category.evidence.map((e, i) => (
          <li key={i} className="border-l-4 border-slate-300 pl-2 text-sm italic text-slate-600">
            “{e}”
          </li>
        ))}
      </ul>
    </article>
  )
}

function ListCard({ title, items, tone }: { title: string; items: string[]; tone: 'green' | 'amber' }) {
  return (
    <section className={`space-y-2 rounded-lg border p-4 ${tone === 'green' ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}>
      <h2 className="font-semibold text-slate-900">{title}</h2>
      <ul className="list-disc space-y-1 pl-5 text-slate-800">
        {items.map((s, i) => (
          <li key={i}>{s}</li>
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
}: {
  title: string
  persona: Persona
  state: ReportState
  onRetry: () => void
  onNewSession: () => void
}) {
  const personaName = PERSONA_CARDS.find((c) => c.id === persona)?.name ?? persona

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <header className="space-y-1">
        <p className="text-sm text-slate-500">StageReady · Report · {title}</p>
        <h1 className="text-3xl font-bold text-slate-900">Your feedback report</h1>
        <p className="text-slate-600">Audience: {personaName}</p>
      </header>

      {state.status === 'loading' && (
        <p role="status" className="rounded bg-amber-50 p-4 text-amber-900">
          Generating your report… Gemini reads your slides and both transcripts. This can take up to a minute.
        </p>
      )}

      {state.status === 'error' && (
        <div role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">The report could not be generated, so no report is shown.</p>
          <p>{state.message}</p>
          <p className="text-xs text-red-700">
            Error code: <code>{state.code}</code>
          </p>
          <p>Your transcripts are still in memory. Retry sends the same session again.</p>
          <Btn onClick={onRetry}>Retry</Btn>
        </div>
      )}

      {state.status === 'done' && <ReportBody data={state.data} />}

      {state.status !== 'loading' && (
        <div className="space-y-1 border-t border-slate-200 pt-4">
          <Btn variant="plain" className="w-full" onClick={onNewSession}>
            Start new session
          </Btn>
          <p className="text-center text-sm text-slate-500">Clears this session (slides, transcripts and report) and returns to Setup.</p>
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
        <p className="rounded border-2 border-purple-400 bg-purple-50 p-3 text-sm text-purple-900">
          <b>Synthetic report.</b> Fixture mode used the sample report in <code>/fixtures</code>. Gemini was not called, and the scores say nothing about a real
          presentation.
        </p>
      )}
      {meta.qaSource === 'sdk-fallback' && (
        <p className="rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          The Q&amp;A part is based on the lower-accuracy live transcript, because the final transcript could not be fetched.
        </p>
      )}

      <section className="flex flex-wrap items-center gap-6 rounded-lg border border-indigo-200 bg-indigo-50 p-5">
        <p className="font-mono text-5xl font-bold text-indigo-900" aria-label="Overall score">
          {report.overallScore.toFixed(1)}
          <span className="text-xl text-indigo-700"> / 10</span>
        </p>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm text-indigo-900">Overall score: the average of Content, Clarity, Audience readiness and Q&amp;A performance. Delivery is not scored.</p>
          <p className="text-slate-800">{report.summary}</p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-slate-900">Presentation</h2>
        {(['content', 'clarity', 'audienceReadiness'] as const).map((k) => (
          <CategoryCard key={k} name={CATEGORY_NAMES[k]} category={report.categories[k]} />
        ))}
        <article className="space-y-1 rounded-lg border border-slate-200 bg-white p-4">
          <header className="flex items-baseline justify-between gap-2">
            <h3 className="font-semibold text-slate-900">Delivery</h3>
            <p className="text-sm font-semibold text-slate-600">{report.delivery.assessed ? 'Not scored' : 'Not assessed'}</p>
          </header>
          {report.delivery.assessed && report.delivery.wordsPerMinute !== null && (
            <p className="text-slate-800">Average pace: {report.delivery.wordsPerMinute} words per minute.</p>
          )}
          <p className="text-sm text-slate-600">{report.delivery.note}</p>
        </article>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-slate-900">Q&amp;A</h2>
        <CategoryCard name={CATEGORY_NAMES.qaPerformance} category={report.categories.qaPerformance} />
        {report.qaFeedback.length > 0 ? (
          <ol className="space-y-3">
            {report.qaFeedback.map((q, i) => (
              <li key={i} className="space-y-1 rounded-lg border border-slate-200 bg-white p-4">
                <p className="font-semibold text-slate-900">
                  Q{i + 1}. {q.question}
                </p>
                <p className="text-sm text-slate-700">
                  <b>Your answer:</b> {q.answerSummary}
                </p>
                <p className="text-sm text-slate-800">
                  <b>Assessment:</b> {q.assessment}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-slate-600">The audience asked no main questions to assess.</p>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <ListCard title="Strengths" items={report.strengths} tone="green" />
        <ListCard title="Weaknesses" items={report.weaknesses} tone="amber" />
      </div>

      <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-xl font-semibold text-slate-900">Recommendations</h2>
        <ol className="list-decimal space-y-2 pl-5">
          {report.improvements.map((imp, i) => (
            <li key={i}>
              <p className="font-medium text-slate-900">{imp.action}</p>
              <p className="text-sm text-slate-600">{imp.why}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
