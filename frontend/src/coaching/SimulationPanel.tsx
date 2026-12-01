import { Btn } from '../shared/Btn'
import {
  COACHING_COOLDOWN_SECONDS,
  MIN_SLIDE_DWELL_SECONDS,
  MIN_WORDS_PER_SLIDE,
  PACE_TOO_FAST_WPM,
  PACE_TOO_SLOW_WPM,
  SIM_BURST_WORDS,
  SIM_FAST_WPM,
  SIM_NORMAL_WPM,
  SIM_SHORT_WORDS,
  SIM_SLOW_WPM,
  SIM_WAIT_SECONDS,
  type CoachingOption,
} from './coachingConfig'
import { currentSlide, slideStats } from './coachingGuardrails'
import { placeholderFor, type useCoachingSimulation } from './useCoachingSimulation'

type Sim = ReturnType<typeof useCoachingSimulation>

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`

const OPTIONS: { id: CoachingOption; label: string }[] = [
  { id: 'on_problem', label: 'Only when a problem is detected' },
  { id: 'every_slide', label: 'Every slide' },
]

/**
 * Fixture mode only. Feeds simulated speech into the real guardrail logic and shows what the coach WOULD do.
 * The feedback is placeholder text: no audio, no microphone, no Gemini, no ElevenLabs.
 */
export function SimulationPanel({ sim: api, onReset }: { sim: Sim; onReset: () => void }) {
  const { sim, addWords, wait, coachMe, setOption } = api
  const slide = currentSlide(sim.tracker)
  const stats = slide === null ? null : slideStats(sim.tracker, slide, sim.clockMs)
  const latestText = sim.latest ? placeholderFor(sim.latest.decision) : null

  return (
    <section aria-label="Simulation" className="mx-auto max-w-4xl space-y-4 rounded-lg border-2 border-dashed border-purple-400 bg-purple-50 p-4">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold text-purple-900">SIMULATION (fixture mode)</h2>
        <p className="text-sm text-purple-900">
          Simulated speech and a simulated clock drive the real guardrail code. There is no microphone, no audio and no service call. Use the real Next and Previous above
          to change slides.
        </p>
      </header>

      <div role="radiogroup" aria-label="Coaching option" className="flex flex-wrap gap-4 text-sm">
        {OPTIONS.map((o) => (
          <label key={o.id} className="flex items-center gap-2">
            <input type="radio" name="coaching-option" checked={sim.option === o.id} onChange={() => setOption(o.id)} />
            {o.label}
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Btn variant="plain" onClick={() => addWords(SIM_BURST_WORDS, SIM_NORMAL_WPM)}>
          Add {SIM_BURST_WORDS} words at {SIM_NORMAL_WPM} wpm
        </Btn>
        <Btn variant="plain" onClick={() => addWords(SIM_BURST_WORDS, SIM_FAST_WPM)}>
          Add {SIM_BURST_WORDS} words at {SIM_FAST_WPM} wpm
        </Btn>
        <Btn variant="plain" onClick={() => addWords(SIM_BURST_WORDS, SIM_SLOW_WPM)}>
          Add {SIM_BURST_WORDS} words at {SIM_SLOW_WPM} wpm
        </Btn>
        <Btn variant="plain" onClick={() => addWords(SIM_SHORT_WORDS, SIM_NORMAL_WPM)}>
          Add {SIM_SHORT_WORDS} words
        </Btn>
        <Btn variant="plain" onClick={() => wait(SIM_WAIT_SECONDS)}>
          Wait {SIM_WAIT_SECONDS} s
        </Btn>
        <Btn onClick={coachMe}>Coach me on this slide</Btn>
        <Btn variant="plain" onClick={onReset}>
          Reset simulation
        </Btn>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
        <div>
          <dt className="text-slate-600">Simulated clock</dt>
          <dd className="font-mono">{clock(sim.clockMs)}</dd>
        </div>
        <div>
          <dt className="text-slate-600">Slide</dt>
          <dd className="font-mono">{slide ?? '-'}</dd>
        </div>
        <div>
          <dt className="text-slate-600">Time on slide</dt>
          <dd className="font-mono">{stats ? `${(stats.dwellMs / 1000).toFixed(1)} s` : '-'}</dd>
        </div>
        <div>
          <dt className="text-slate-600">Words / pace</dt>
          <dd className="font-mono">{stats ? `${stats.words} / ${stats.wpm === null ? '-' : `${Math.round(stats.wpm)} wpm`}` : '-'}</dd>
        </div>
        <div>
          <dt className="text-slate-600">Feedback given</dt>
          <dd className="font-mono">{stats ? (stats.feedbackGiven ? 'yes' : 'no') : '-'}</dd>
        </div>
      </dl>

      <div aria-live="polite" className="space-y-1 rounded border border-purple-300 bg-white p-3">
        <p className="text-xs font-semibold uppercase text-slate-500">Decision</p>
        <p data-testid="decision" className="font-medium text-slate-900">
          {sim.latest ? sim.latest.text : 'No decision yet. Change slides or click Coach me on this slide.'}
        </p>
        {latestText && <p className="text-sm italic text-slate-700">{latestText}</p>}
      </div>

      <div>
        <p className="text-xs font-semibold uppercase text-slate-500">Decision log (newest first)</p>
        {sim.log.length === 0 ? (
          <p className="text-sm text-slate-600">Empty.</p>
        ) : (
          <ol data-testid="decision-log" className="max-h-56 space-y-1 overflow-auto text-sm">
            {sim.log.map((e) => (
              <li key={e.id} className={e.decision.coach ? 'text-emerald-900' : 'text-slate-700'}>
                <span className="font-mono text-xs text-slate-500">
                  {clock(e.clockMs)} {e.trigger}:
                </span>{' '}
                {e.text}
              </li>
            ))}
          </ol>
        )}
      </div>

      <p className="text-xs text-slate-600">
        Rules in force: at least {MIN_WORDS_PER_SLIDE} words, at least {MIN_SLIDE_DWELL_SECONDS} s on the slide, {COACHING_COOLDOWN_SECONDS} s cooldown, fast above{' '}
        {PACE_TOO_FAST_WPM} wpm, slow below {PACE_TOO_SLOW_WPM} wpm, no repeat for a covered slide.
      </p>
    </section>
  )
}
