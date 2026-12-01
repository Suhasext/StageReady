import { useCallback, useState } from 'react'
import { DEFAULT_COACHING_OPTION, type CoachingOption } from './coachingConfig'
import {
  applyEvent,
  changeSlideAndDecide,
  createTracker,
  decideManual,
  describeDecision,
  type CoachDecision,
  type CoachReason,
  type TrackerState,
} from './coachingGuardrails'

// Simulation for fixture mode. It feeds made-up speech and a made-up clock into the real guardrail code.
// It uses no microphone, no network and no audio, so it cannot use credits.

const MS_PER_MINUTE = 60_000
const MS_PER_SECOND = 1000

/** Stand-in for the spoken feedback. Build step 4 replaces this with Gemini text and ElevenLabs speech. */
const PLACEHOLDER_FEEDBACK: Record<CoachReason, string> = {
  pace_fast: '[Placeholder] That last slide went quickly. Try slowing down a little.',
  pace_slow: '[Placeholder] That last slide moved slowly. Try picking up the pace.',
  slide_complete: '[Placeholder] Thanks, that slide is done. Short feedback would go here.',
  manual: '[Placeholder] Here is feedback on this slide, as you asked.',
}

export interface LogEntry {
  id: number
  clockMs: number
  trigger: 'slide change' | 'Coach me'
  decision: CoachDecision
  text: string
}

interface SimState {
  tracker: TrackerState
  /** The simulated clock. Only the simulation buttons move it. */
  clockMs: number
  option: CoachingOption
  log: LogEntry[]
  latest: LogEntry | null
  nextId: number
}

function initial(firstSlide: number): SimState {
  return {
    tracker: applyEvent(createTracker(), { type: 'slide_changed', slide: firstSlide, atMs: 0 }),
    clockMs: 0,
    option: DEFAULT_COACHING_OPTION,
    log: [],
    latest: null,
    nextId: 1,
  }
}

/** Logs the decision and, when the coach would speak, records the (instant, text-only) feedback turn. */
function record(prev: SimState, tracker: TrackerState, trigger: LogEntry['trigger'], decision: CoachDecision): SimState {
  const entry: LogEntry = { id: prev.nextId, clockMs: prev.clockMs, trigger, decision, text: describeDecision(decision) }
  let next = tracker
  if (decision.coach) {
    next = applyEvent(next, { type: 'feedback_started', slide: decision.slide, atMs: prev.clockMs })
    next = applyEvent(next, { type: 'feedback_ended', atMs: prev.clockMs })
  }
  return { ...prev, tracker: next, log: [entry, ...prev.log], latest: entry, nextId: prev.nextId + 1 }
}

export function placeholderFor(decision: CoachDecision): string | null {
  return decision.coach ? PLACEHOLDER_FEEDBACK[decision.reason] : null
}

export function useCoachingSimulation(firstSlide: number) {
  const [sim, setSim] = useState(() => initial(firstSlide))

  /** `slide` is 1-based. Call it on every real Next or Previous. */
  const slideChanged = useCallback((slide: number) => {
    setSim((prev) => {
      const r = changeSlideAndDecide(prev.tracker, slide, prev.clockMs, prev.option)
      return r.decision ? record(prev, r.state, 'slide change', r.decision) : { ...prev, tracker: r.state }
    })
  }, [])

  /** The presenter says `count` words at `wpm`: the clock moves on by the time that takes. */
  const addWords = useCallback((count: number, wpm: number) => {
    setSim((prev) => {
      const clockMs = prev.clockMs + Math.round((count / wpm) * MS_PER_MINUTE)
      return { ...prev, clockMs, tracker: applyEvent(prev.tracker, { type: 'words', count, atMs: clockMs }) }
    })
  }, [])

  const wait = useCallback((seconds: number) => setSim((prev) => ({ ...prev, clockMs: prev.clockMs + seconds * MS_PER_SECOND })), [])

  const coachMe = useCallback(() => {
    setSim((prev) => record(prev, prev.tracker, 'Coach me', decideManual(prev.tracker, prev.clockMs)))
  }, [])

  const setOption = useCallback((option: CoachingOption) => setSim((prev) => ({ ...prev, option })), [])
  const reset = useCallback((slide: number) => setSim((prev) => ({ ...initial(slide), option: prev.option })), [])

  return { sim, slideChanged, addWords, wait, coachMe, setOption, reset }
}
