import { formatClock as formatDuration, type PresentationResult } from '../presentation/transcript'
import { Btn } from '../shared/Btn'
import { displayTitle } from '../shared/displayTitle'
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
  onBack,
}: {
  title: string
  presentation: PresentationResult
  coaching: CoachingResult
  /** Extra line under the comment count, for example that a comment was dropped. */
  note?: string
  onContinue: () => void
  /** Shows a Back to Setup button when given. */
  onBack?: () => void
}) {
  const spoke = coaching.summary.comments.filter((c) => c.speak).length
  return (
    <main className="page max-w-3xl space-y-6">
      <header className="space-y-1">
        {onBack && (
          <Btn variant="plain" size="sm" onClick={onBack}>
            ← Back to Setup
          </Btn>
        )}
        <p className="eyebrow">Live coaching</p>
        <h1>{displayTitle(title)}</h1>
      </header>
      <section data-testid="coaching-ended" className="card tilt-none space-y-4">
        <h2 className="text-3xl">Presentation ended</h2>
        <p data-tone={presentation.fixture ? 'fixture' : undefined} className="callout" data-testid="transcript-source">
          {SOURCE_TEXT[coaching.transcriptSource](presentation.wordCount)}
        </p>
        <dl className="grid grid-cols-3 gap-3 text-center text-sm">
          {[
            ['Words', String(presentation.wordCount)],
            ['Duration', formatDuration(presentation.durationMs)],
            ['Average pace', presentation.wordsPerMinute === null ? '-' : `${presentation.wordsPerMinute} wpm`],
          ].map(([label, value]) => (
            <div key={label} className="card small alt flat">
              <dt className="t-pencil">{label}</dt>
              <dd className="mono text-lg font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm">
          Coaching comments: {spoke} with text, {coaching.summary.comments.length - spoke} silent or failed.
          {note ? ` ${note}` : ''}
        </p>
        {coaching.summary.slides.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b-2 border-[var(--ink)]">
                <th className="py-1">Slide</th>
                <th>Words</th>
                <th>Time on slide</th>
                <th>Pace</th>
              </tr>
            </thead>
            <tbody className="mono">
              {coaching.summary.slides.map((s) => (
                <tr key={s.slide} className="border-b border-[var(--sand)]">
                  <td className="py-1">{s.slide}</td>
                  <td>{s.words}</td>
                  <td>{(s.dwellMs / 1000).toFixed(1)} s</td>
                  <td>{s.wpm === null ? '-' : `${Math.round(s.wpm)} wpm`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Btn size="lg" className="w-full" onClick={onContinue}>
          Continue to Q&amp;A
        </Btn>
      </section>
    </main>
  )
}
