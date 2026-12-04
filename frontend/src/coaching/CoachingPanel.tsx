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
    <section aria-label="Coaching" className="mx-auto max-w-4xl space-y-3 rounded-lg border border-slate-300 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="radiogroup" aria-label="Coaching option" className="flex flex-wrap gap-4 text-sm">
          {OPTIONS.map((o) => (
            <label key={o.id} className="flex items-center gap-2">
              <input type="radio" name="coaching-option" checked={option === o.id} onChange={() => onOption(o.id)} />
              {o.label}
            </label>
          ))}
        </div>
        <Btn onClick={onCoachMe} disabled={coachMeDisabled}>
          Coach me on this slide
        </Btn>
      </div>

      <p aria-live="polite" data-testid="coach-status" className="text-sm text-slate-700">
        {status}
      </p>

      <div>
        <h2 className="text-sm font-semibold text-slate-800">Coaching comments</h2>
        {comments.length === 0 ? (
          <p className="text-sm text-slate-600">None yet.</p>
        ) : (
          <ol data-testid="coaching-log" className="space-y-2">
            {comments.map((c) => (
              <li key={c.id} className={`rounded border p-2 text-sm ${c.error ? 'border-red-300 bg-red-50' : c.speak ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200 bg-slate-50'}`}>
                <p className="text-xs font-semibold text-slate-600">
                  Slide {c.slide} · {REASON_LABEL[c.reason]} · {formatClock(c.atMs)} · {SOURCE_LABEL[c.source]} · {VOICE_LABEL[c.voice]}
                </p>
                <p className="text-slate-900">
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
