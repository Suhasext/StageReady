import { Btn } from '../shared/Btn'
import type { CoachingOption } from './coachingConfig'
import type { CoachReason } from './coachingGuardrails'
import type { CoachingLogEntry } from './coachingSession'
import { formatClock } from './formatClock'

// Presentational only: the coaching option, the Coach me button, a status line and the comments. Used by the fixture
// and the live Live coaching views. All behaviour comes in through props.

const OPTIONS: { id: CoachingOption; label: string }[] = [
  { id: 'on_problem', label: 'Only when a problem is detected' },
  { id: 'every_slide', label: 'Every slide' },
]

const REASON_LABEL: Record<CoachReason, string> = {
  pace_fast: 'pace: too fast',
  pace_slow: 'pace: too slow',
  slide_complete: 'slide finished',
  slide_check: 'slide check',
  manual: 'you asked',
}

const VOICE_LABEL: Record<CoachingLogEntry['voice'], string> = {
  'would speak': 'would speak (voice not connected yet)',
  speaking: 'speaking now',
  spoken: 'spoken',
  stopped: 'audio stopped',
  'voice failed': 'text only (the audio failed)',
  silent: 'silent',
}

const SOURCE_LABEL: Record<CoachingLogEntry['source'], string> = { fixture: 'fixture', gemini: 'Gemini', error: 'error' }

export function CoachingPanel({
  option,
  onOption,
  onCoachMe,
  coachMeDisabled,
  status,
  comments,
}: {
  option: CoachingOption
  onOption: (option: CoachingOption) => void
  onCoachMe: () => void
  coachMeDisabled: boolean
  status: string
  comments: CoachingLogEntry[]
}) {
  return (
    <section aria-label="Coaching" className="card tilt-none space-y-4">
      <h2 className="text-2xl">Coach's margin notes</h2>

      <fieldset className="space-y-1 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold">When should the coach speak?</legend>
        <div role="radiogroup" aria-label="Coaching option" className="space-y-1 text-sm">
          {OPTIONS.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="coaching-option" className="accent-[var(--rust)]" checked={option === o.id} onChange={() => onOption(o.id)} />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>

      <Btn onClick={onCoachMe} disabled={coachMeDisabled} className="w-full">
        Coach me on this slide
      </Btn>

      <p aria-live="polite" data-testid="coach-status" className="callout">
        {status}
      </p>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Coaching comments</h3>
        {comments.length === 0 ? (
          <p className="t-pencil text-sm">None yet.</p>
        ) : (
          <ol data-testid="coaching-log" className="stack max-h-[28rem] space-y-4 overflow-auto px-1 pb-2 pt-3">
            {comments.map((c) => (
              <li key={c.id} className="sticky" data-tone={c.error ? 'error' : undefined}>
                <p className="note-meta font-semibold">
                  Slide {c.slide} · {REASON_LABEL[c.reason]} · {formatClock(c.atMs)} · {SOURCE_LABEL[c.source]} · {VOICE_LABEL[c.voice]}
                </p>
                <p className="note-text">
                  {c.error ? `No comment for this slide (the coach could not be reached): ${c.error}` : c.speak ? c.comment : 'The coach had nothing to add for this slide, so it stays silent.'}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
