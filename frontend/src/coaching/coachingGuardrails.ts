// Live coaching guardrails (PRD FR-11 and FR-12). Pure logic: no React, no network, no clock, no audio.
// The caller passes every timestamp in milliseconds, so the same code runs on simulated or real speech.
// All thresholds come from coachingConfig.ts. The two numbers below are unit conversions, not settings.

import {
  COACHING_COOLDOWN_SECONDS,
  MIN_SLIDE_DWELL_SECONDS,
  MIN_WORDS_PER_SLIDE,
  PACE_TOO_FAST_WPM,
  PACE_TOO_SLOW_WPM,
  type CoachingOption,
} from './coachingConfig.ts'

const MS_PER_SECOND = 1000
const MS_PER_MINUTE = 60_000

// ---------------------------------------------------------------------------
// Tracking
// ---------------------------------------------------------------------------

/** One stay on one slide. Words are attributed by their own timestamp. */
export interface Visit {
  slide: number
  enterMs: number
  /** Null while the presenter is still on the slide. */
  leaveMs: number | null
  words: number
}

export interface TrackerState {
  visits: readonly Visit[]
  /** Slides that already received feedback (started or on demand). */
  coveredSlides: readonly number[]
  /** The slide whose feedback is being delivered right now, or null. */
  feedbackInProgressSlide: number | null
  /** When the last feedback turn ended. Null before the first one. */
  lastFeedbackEndedAtMs: number | null
}

export type CoachingEvent =
  /** The presenter moved to `slide` (1-based). The first one starts the first visit. */
  | { type: 'slide_changed'; slide: number; atMs: number }
  /** `count` words were spoken, ending at `atMs`. Use the words' own timestamp, not the time they arrived. */
  | { type: 'words'; count: number; atMs: number }
  | { type: 'feedback_started'; slide: number; atMs: number }
  | { type: 'feedback_ended'; atMs: number }
  /** A "slide check" came back with nothing to say. No feedback was heard, so the turn closes without starting the cooldown. */
  | { type: 'feedback_withdrawn' }

export function createTracker(): TrackerState {
  return { visits: [], coveredSlides: [], feedbackInProgressSlide: null, lastFeedbackEndedAtMs: null }
}

export function applyEvent(state: TrackerState, event: CoachingEvent): TrackerState {
  switch (event.type) {
    case 'slide_changed': {
      const open = state.visits.at(-1)
      if (open && open.leaveMs === null && open.slide === event.slide) return state
      const visits = state.visits.map((v, i) =>
        i === state.visits.length - 1 && v.leaveMs === null ? { ...v, leaveMs: Math.max(event.atMs, v.enterMs) } : v,
      )
      return { ...state, visits: [...visits, { slide: event.slide, enterMs: event.atMs, leaveMs: null, words: 0 }] }
    }
    case 'words': {
      if (!Number.isFinite(event.count) || event.count <= 0) return state
      let target = -1
      state.visits.forEach((v, i) => {
        if (v.enterMs <= event.atMs) target = i
      })
      if (target < 0) return state
      return { ...state, visits: state.visits.map((v, i) => (i === target ? { ...v, words: v.words + event.count } : v)) }
    }
    case 'feedback_started':
      return {
        ...state,
        feedbackInProgressSlide: event.slide,
        coveredSlides: state.coveredSlides.includes(event.slide) ? state.coveredSlides : [...state.coveredSlides, event.slide],
      }
    case 'feedback_ended':
      if (state.feedbackInProgressSlide === null) return state
      return { ...state, feedbackInProgressSlide: null, lastFeedbackEndedAtMs: event.atMs }
    case 'feedback_withdrawn':
      if (state.feedbackInProgressSlide === null) return state
      return { ...state, feedbackInProgressSlide: null }
  }
}

/** The slide the presenter is on now, or null before the first slide_changed. */
export function currentSlide(state: TrackerState): number | null {
  const open = state.visits.at(-1)
  return open && open.leaveMs === null ? open.slide : null
}

export interface Measure {
  dwellMs: number
  words: number
  /** Words per minute (words divided by time on the slide). Null when no time has passed. */
  wpm: number | null
}

function measure(dwellMs: number, words: number): Measure {
  return { dwellMs, words, wpm: dwellMs > 0 ? (words * MS_PER_MINUTE) / dwellMs : null }
}

function visitMeasure(v: Visit, nowMs: number): Measure {
  return measure(Math.max(0, (v.leaveMs ?? nowMs) - v.enterMs), v.words)
}

/** What the tracker knows about one slide, across all visits to it. */
export interface SlideStats extends Measure {
  slide: number
  visits: number
  feedbackGiven: boolean
}

export function slideStats(state: TrackerState, slide: number, nowMs: number): SlideStats {
  let dwellMs = 0
  let words = 0
  let visits = 0
  for (const v of state.visits) {
    if (v.slide !== slide) continue
    visits += 1
    dwellMs += visitMeasure(v, nowMs).dwellMs
    words += v.words
  }
  return { slide, visits, feedbackGiven: state.coveredSlides.includes(slide), ...measure(dwellMs, words) }
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

export type PaceFlag = 'fast' | 'slow'
/**
 * Why Gemini is asked about a slide. The app decides pace itself (pace_fast, pace_slow). For a slide at a normal pace it asks Gemini
 * to look for jargon or an unclear explanation: slide_check in "Only when a problem is detected" (Gemini says nothing unless it finds
 * one), slide_complete in "Every slide" (a brief positive remark is allowed). manual is the Coach me button.
 */
export type CoachReason = 'pace_fast' | 'pace_slow' | 'slide_complete' | 'slide_check' | 'manual'
export type SkipReason =
  | 'no_slide'
  | 'feedback_in_progress'
  | 'already_covered'
  | 'too_quick'
  | 'too_few_words'
  | 'cooldown'

export type CoachDecision =
  | { coach: true; slide: number; reason: CoachReason; pace: PaceFlag | null; dwellMs: number; words: number; wpm: number | null }
  | { coach: false; slide: number | null; skip: SkipReason; dwellMs: number; words: number; wpm: number | null; cooldownLeftMs?: number }

/**
 * Pace is judged only with enough words (MIN_WORDS_PER_SLIDE) and a measurable dwell time.
 * `needDwell` also requires MIN_SLIDE_DWELL_SECONDS, so a very short stay cannot produce a huge pace number.
 */
export function paceFlag(m: Measure, needDwell: boolean): PaceFlag | null {
  if (m.wpm === null || m.words < MIN_WORDS_PER_SLIDE) return null
  if (needDwell && m.dwellMs < MIN_SLIDE_DWELL_SECONDS * MS_PER_SECOND) return null
  if (m.wpm > PACE_TOO_FAST_WPM) return 'fast'
  if (m.wpm < PACE_TOO_SLOW_WPM) return 'slow'
  return null
}

const skip = (slide: number | null, m: Measure, reason: SkipReason, extra?: { cooldownLeftMs: number }): CoachDecision => ({
  coach: false,
  slide,
  skip: reason,
  dwellMs: m.dwellMs,
  words: m.words,
  wpm: m.wpm,
  ...extra,
})

const coach = (slide: number, m: Measure, reason: CoachReason, pace: PaceFlag | null): CoachDecision => ({
  coach: true,
  slide,
  reason,
  pace,
  dwellMs: m.dwellMs,
  words: m.words,
  wpm: m.wpm,
})

const NO_DATA: Measure = { dwellMs: 0, words: 0, wpm: null }

/**
 * Automatic feedback for the slide the presenter just left (the last closed visit). Call it once, right after a
 * slide_changed event, or use changeSlideAndDecide. The decision is not queued: if it says no, it is gone.
 * Order of checks: feedback in progress, already covered, left too quickly, too few words, cooldown, then pace.
 * A slide that passes them all is always sent to the coach. A pace problem is the reason when there is one. Otherwise the reason is
 * slide_check ("Only when a problem is detected": Gemini decides whether jargon or clarity is worth a comment, and may say nothing)
 * or slide_complete ("Every slide").
 */
export function decideAfterSlideChange(state: TrackerState, option: CoachingOption): CoachDecision {
  const left = state.visits.length >= 2 ? state.visits[state.visits.length - 2] : undefined
  if (!left || left.leaveMs === null) return skip(null, NO_DATA, 'no_slide')
  const nowMs = left.leaveMs
  const m = visitMeasure(left, nowMs)

  if (state.feedbackInProgressSlide !== null) return skip(left.slide, m, 'feedback_in_progress')
  if (state.coveredSlides.includes(left.slide)) return skip(left.slide, m, 'already_covered')
  if (m.dwellMs < MIN_SLIDE_DWELL_SECONDS * MS_PER_SECOND) return skip(left.slide, m, 'too_quick')
  if (m.words < MIN_WORDS_PER_SLIDE) return skip(left.slide, m, 'too_few_words')
  if (state.lastFeedbackEndedAtMs !== null) {
    const sinceMs = nowMs - state.lastFeedbackEndedAtMs
    const cooldownMs = COACHING_COOLDOWN_SECONDS * MS_PER_SECOND
    if (sinceMs < cooldownMs) return skip(left.slide, m, 'cooldown', { cooldownLeftMs: cooldownMs - sinceMs })
  }

  const pace = paceFlag(m, false)
  if (pace === 'fast') return coach(left.slide, m, 'pace_fast', pace)
  if (pace === 'slow') return coach(left.slide, m, 'pace_slow', pace)
  return coach(left.slide, m, option === 'every_slide' ? 'slide_complete' : 'slide_check', null)
}

/**
 * "Coach me on this slide". It bypasses the problem check, the minimum dwell and the cooldown, because the user asked.
 * It does not bypass the minimum words. It is allowed on a slide that already got feedback (decision recorded in the README).
 * It uses everything said on the slide so far, across visits.
 */
export function decideManual(state: TrackerState, nowMs: number): CoachDecision {
  const slide = currentSlide(state)
  if (slide === null) return skip(null, NO_DATA, 'no_slide')
  const stats = slideStats(state, slide, nowMs)
  if (state.feedbackInProgressSlide !== null) return skip(slide, stats, 'feedback_in_progress')
  if (stats.words < MIN_WORDS_PER_SLIDE) return skip(slide, stats, 'too_few_words')
  return coach(slide, stats, 'manual', paceFlag(stats, true))
}

/** Records a slide change and decides on the slide that was left. `decision` is null for the first slide or a repeat of the same slide. */
export function changeSlideAndDecide(
  state: TrackerState,
  slide: number,
  atMs: number,
  option: CoachingOption,
): { state: TrackerState; decision: CoachDecision | null } {
  const next = applyEvent(state, { type: 'slide_changed', slide, atMs })
  if (next === state || state.visits.length === 0) return { state: next, decision: null }
  return { state: next, decision: decideAfterSlideChange(next, option) }
}

// ---------------------------------------------------------------------------
// Text for the simulation panel and logs
// ---------------------------------------------------------------------------

const SKIP_TEXT: Record<SkipReason, string> = {
  no_slide: 'there is no finished slide to coach',
  feedback_in_progress: 'feedback is already being delivered (dropped, not queued)',
  already_covered: 'this slide already got feedback',
  too_quick: 'the slide was left too quickly',
  too_few_words: 'too few words were spoken on the slide',
  cooldown: 'the cooldown has not finished',
}

export function describeDecision(d: CoachDecision): string {
  const where = d.slide === null ? 'no slide' : `slide ${d.slide}`
  const facts = `${d.words} words, ${(d.dwellMs / MS_PER_SECOND).toFixed(1)} s${d.wpm === null ? '' : `, ${Math.round(d.wpm)} wpm`}`
  if (d.coach) return `Coach would speak: ${d.reason} on ${where} (${facts})`
  const wait = d.cooldownLeftMs === undefined ? '' : ` (${Math.ceil(d.cooldownLeftMs / MS_PER_SECOND)} s left)`
  return `Coach stays silent on ${where}: ${SKIP_TEXT[d.skip]}${wait} (${facts})`
}
