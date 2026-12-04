import { formatClock as formatDuration, type PresentationResult } from '../presentation/transcript'
import { Btn } from '../shared/Btn'
import type { CoachingResult } from './coachingResult'

// Presentational only: the screen after End Presentation, for the fixture and the live views.

const SOURCE_TEXT: Record<CoachingResult['transcriptSource'], (words: number) => string> = {
  'simulated words': (words) =>
    `Fixture mode: the transcript is the ${words} simulated words you added (words from the fixture transcript, in order), over the simulated time.`,
  'fixture transcript': () => 'Fixture mode: no simulated words were added, so the fixture transcript and its duration are used instead.',
  'batch transcript': () =>
    'The transcript is your recording transcribed after the presentation, as in Silent mode. The per-slide words below come from the live transcript the coach used, so they can differ.',
}

export function CoachingEndedView({
  title,
  presentation,
  coaching,
  note,
  onContinue,
}: {
  title: string
  presentation: PresentationResult
  coaching: CoachingResult
  /** Extra line under the comment count, for example that a comment was dropped. */
  note?: string
  onContinue: () => void
}) {
  const spoke = coaching.summary.comments.filter((c) => c.speak).length
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">Live coaching</p>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      </header>
      <section data-testid="coaching-ended" className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-900">Presentation ended</h2>
        <p
          className={`rounded border p-2 text-sm ${presentation.fixture ? 'border-purple-300 bg-purple-50 text-purple-900' : 'border-slate-300 bg-slate-50 text-slate-800'}`}
          data-testid="transcript-source"
        >
          {SOURCE_TEXT[coaching.transcriptSource](presentation.wordCount)}
        </p>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-slate-600">Words</dt>
            <dd className="font-mono">{presentation.wordCount}</dd>
          </div>
          <div>
            <dt className="text-slate-600">Duration</dt>
            <dd className="font-mono">{formatDuration(presentation.durationMs)}</dd>
          </div>
          <div>
            <dt className="text-slate-600">Average pace</dt>
            <dd className="font-mono">{presentation.wordsPerMinute === null ? '-' : `${presentation.wordsPerMinute} wpm`}</dd>
          </div>
        </dl>
        <p className="text-sm text-slate-700">
          Coaching comments: {spoke} with text, {coaching.summary.comments.length - spoke} silent or failed.
          {note ? ` ${note}` : ''}
        </p>
        {coaching.summary.slides.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-slate-600">
                <th className="py-1">Slide</th>
                <th>Words</th>
                <th>Time on slide</th>
                <th>Pace</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {coaching.summary.slides.map((s) => (
                <tr key={s.slide} className="border-b border-slate-100">
                  <td className="py-1">{s.slide}</td>
                  <td>{s.words}</td>
                  <td>{(s.dwellMs / 1000).toFixed(1)} s</td>
                  <td>{s.wpm === null ? '-' : `${Math.round(s.wpm)} wpm`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Btn className="w-full" onClick={onContinue}>
          Continue to Q&amp;A
        </Btn>
      </section>
    </main>
  )
}
