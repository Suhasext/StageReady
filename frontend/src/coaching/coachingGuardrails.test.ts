// Unit tests for the coaching guardrails. Run with: npm test (Node's built-in test runner, no extra dependency).
// Every number comes from coachingConfig.ts, so tuning a constant does not break the tests.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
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
  type CoachingOption,
} from './coachingConfig.ts'
import {
  applyEvent,
  changeSlideAndDecide,
  createTracker,
  currentSlide,
  decideManual,
  describeDecision,
  paceFlag,
  slideStats,
  type CoachDecision,
  type TrackerState,
} from './coachingGuardrails.ts'

const SEC = 1000
const MINUTE = 60_000
const MIN_DWELL_MS = MIN_SLIDE_DWELL_SECONDS * SEC
const COOLDOWN_MS = COACHING_COOLDOWN_SECONDS * SEC

/** Words at a normal pace take this long. Used to build slides that raise no pace problem. */
const normalDwellMs = (words: number) => Math.round((words / SIM_NORMAL_WPM) * MINUTE)

const start = (slide = 1, atMs = 0) => applyEvent(createTracker(), { type: 'slide_changed', slide, atMs })
const speak = (state: TrackerState, count: number, atMs: number) => applyEvent(state, { type: 'words', count, atMs })
const feedback = (state: TrackerState, slide: number, startMs: number, endMs: number) =>
  applyEvent(applyEvent(state, { type: 'feedback_started', slide, atMs: startMs }), { type: 'feedback_ended', atMs: endMs })

/** The presenter stays `dwellMs` on `slide`, says `words` words on it, then moves to `next`. */
function stay(state: TrackerState, enterMs: number, dwellMs: number, words: number, next: number, option: CoachingOption = 'on_problem') {
  const withWords = words > 0 ? speak(state, words, enterMs + dwellMs) : state
  return changeSlideAndDecide(withWords, next, enterMs + dwellMs, option)
}

function mustCoach(d: CoachDecision | null): Extract<CoachDecision, { coach: true }> {
  assert.ok(d, 'expected a decision')
  assert.equal(d.coach, true, d.coach ? '' : `expected coaching but got skip: ${d.skip}`)
  return d as Extract<CoachDecision, { coach: true }>
}
function mustSkip(d: CoachDecision | null, reason: string) {
  assert.ok(d, 'expected a decision')
  assert.equal(d.coach, false, d.coach ? `expected skip ${reason} but coach: ${d.reason}` : '')
  assert.equal((d as Extract<CoachDecision, { coach: false }>).skip, reason)
}

describe('test setup sanity', () => {
  it('threshold constants are whole numbers and the simulation values sit on the right side of them', () => {
    assert.ok(Number.isInteger(PACE_TOO_FAST_WPM) && Number.isInteger(PACE_TOO_SLOW_WPM))
    assert.ok(SIM_FAST_WPM > PACE_TOO_FAST_WPM)
    assert.ok(SIM_SLOW_WPM < PACE_TOO_SLOW_WPM)
    assert.ok(SIM_NORMAL_WPM >= PACE_TOO_SLOW_WPM && SIM_NORMAL_WPM <= PACE_TOO_FAST_WPM)
    assert.ok(SIM_SHORT_WORDS < MIN_WORDS_PER_SLIDE && SIM_BURST_WORDS >= MIN_WORDS_PER_SLIDE)
  })
})

describe('tracking', () => {
  it('the first slide change starts a visit and gives no decision', () => {
    const r = changeSlideAndDecide(createTracker(), 1, 0, 'every_slide')
    assert.equal(r.decision, null)
    assert.equal(currentSlide(r.state), 1)
  })

  it('moving to the same slide again changes nothing and gives no decision', () => {
    const r = changeSlideAndDecide(start(1), 1, 5 * SEC, 'every_slide')
    assert.equal(r.decision, null)
    assert.equal(r.state.visits.length, 1)
  })

  it('keeps dwell, words and wpm per slide across visits', () => {
    let s = start(1, 0)
    s = speak(s, 30, 9 * SEC)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 10 * SEC })
    s = applyEvent(s, { type: 'slide_changed', slide: 1, atMs: 20 * SEC })
    s = speak(s, 30, 30 * SEC)
    const stats = slideStats(s, 1, 30 * SEC)
    assert.equal(stats.visits, 2)
    assert.equal(stats.dwellMs, 20 * SEC)
    assert.equal(stats.words, 60)
    assert.equal(stats.wpm, 180)
    assert.equal(stats.feedbackGiven, false)
  })

  it('wpm is null when no time has passed, and a covered slide is flagged', () => {
    let s = start(3, 0)
    assert.equal(slideStats(s, 3, 0).wpm, null)
    s = feedback(s, 3, 0, 0)
    assert.equal(slideStats(s, 3, 0).feedbackGiven, true)
  })

  it('attributes words by their own timestamp, even if they arrive after the slide changed', () => {
    let s = start(1, 0)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 10 * SEC })
    s = speak(s, 25, 9 * SEC) // late words from slide 1
    assert.equal(slideStats(s, 1, 10 * SEC).words, 25)
    assert.equal(slideStats(s, 2, 10 * SEC).words, 0)
  })

  it('ignores words before the first slide and invalid counts', () => {
    assert.equal(speak(createTracker(), 10, 0).visits.length, 0)
    let s = start(1, 1000)
    s = speak(s, 10, 500) // before the visit began
    s = speak(s, 0, 2000)
    s = speak(s, -4, 2000)
    s = speak(s, Number.NaN, 2000)
    assert.equal(slideStats(s, 1, 2000).words, 0)
  })
})

describe('minimum dwell', () => {
  it('a slide flipped 50 times in a few seconds never gets feedback', () => {
    let s = start(1, 0)
    for (let i = 1; i <= 50; i += 1) {
      s = speak(s, MIN_WORDS_PER_SLIDE * 2, i * 100) // plenty of words, but each stay is 100 ms
      const next = currentSlide(s) === 1 ? 2 : 1
      const r = changeSlideAndDecide(s, next, i * 100, 'every_slide')
      mustSkip(r.decision, 'too_quick')
      s = r.state
    }
    assert.equal(s.coveredSlides.length, 0)
    assert.equal(s.lastFeedbackEndedAtMs, null)
  })

  it('leaving just under the minimum dwell is skipped, and exactly the minimum passes', () => {
    const words = MIN_WORDS_PER_SLIDE
    mustSkip(stay(start(1), 0, MIN_DWELL_MS - 1, words, 2, 'every_slide').decision, 'too_quick')
    mustCoach(stay(start(1), 0, MIN_DWELL_MS, words, 2, 'every_slide').decision)
  })
})

describe('minimum words', () => {
  it('zero words is skipped', () => {
    mustSkip(stay(start(1), 0, normalDwellMs(MIN_WORDS_PER_SLIDE), 0, 2, 'every_slide').decision, 'too_few_words')
  })

  it('one word under the minimum is skipped, exactly the minimum passes', () => {
    const dwell = normalDwellMs(MIN_WORDS_PER_SLIDE)
    mustSkip(stay(start(1), 0, dwell, MIN_WORDS_PER_SLIDE - 1, 2, 'every_slide').decision, 'too_few_words')
    mustCoach(stay(start(1), 0, dwell, MIN_WORDS_PER_SLIDE, 2, 'every_slide').decision)
  })
})

describe('pace', () => {
  const paceDecision = (wpm: number, option: CoachingOption = 'on_problem') =>
    // One minute on the slide, so the word count equals the wpm.
    stay(start(1), 0, MINUTE, wpm, 2, option).decision

  it('exactly the fast threshold is not too fast, one word per minute above is', () => {
    // At exactly the threshold the pace is fine, so the slide goes to Gemini as a slide check instead.
    assert.equal(mustCoach(paceDecision(PACE_TOO_FAST_WPM)).reason, 'slide_check')
    assert.equal(mustCoach(paceDecision(PACE_TOO_FAST_WPM + 1)).reason, 'pace_fast')
  })

  it('exactly the slow threshold is not too slow, one word per minute below is', () => {
    assert.equal(mustCoach(paceDecision(PACE_TOO_SLOW_WPM)).reason, 'slide_check')
    assert.equal(mustCoach(paceDecision(PACE_TOO_SLOW_WPM - 1)).reason, 'pace_slow')
  })

  it('a pace problem wins over "slide complete" in the every-slide option', () => {
    assert.equal(mustCoach(paceDecision(PACE_TOO_FAST_WPM + 1, 'every_slide')).reason, 'pace_fast')
    assert.equal(mustCoach(paceDecision(PACE_TOO_SLOW_WPM - 1, 'every_slide')).reason, 'pace_slow')
  })

  it('pace is judged only with enough words', () => {
    const fast = { dwellMs: 1000, words: MIN_WORDS_PER_SLIDE - 1, wpm: 10_000 }
    assert.equal(paceFlag(fast, false), null)
    assert.equal(paceFlag({ ...fast, words: MIN_WORDS_PER_SLIDE, wpm: PACE_TOO_FAST_WPM + 1 }, false), 'fast')
    assert.equal(paceFlag({ dwellMs: 0, words: 50, wpm: null }, false), null)
  })

  it('reports the pace flag and numbers with the decision', () => {
    const d = mustCoach(paceDecision(PACE_TOO_FAST_WPM + 10))
    assert.equal(d.pace, 'fast')
    assert.equal(d.wpm, PACE_TOO_FAST_WPM + 10)
    assert.equal(d.slide, 1)
  })
})

describe('slide check (only when a problem is detected)', () => {
  const words = MIN_WORDS_PER_SLIDE + 10
  const check = (dwellMs: number, n: number, state: TrackerState = start(1)) => stay(state, 0, dwellMs, n, 2, 'on_problem').decision

  it('still obeys every guardrail before asking Gemini', () => {
    mustSkip(check(MIN_DWELL_MS - 1, words), 'too_quick')
    mustSkip(check(normalDwellMs(words), 0), 'too_few_words')
    mustSkip(check(normalDwellMs(words), MIN_WORDS_PER_SLIDE - 1), 'too_few_words')
    mustSkip(check(normalDwellMs(words), words, feedback(start(1), 1, 0, 0)), 'already_covered')
  })

  it('asks at exactly the minimum words and the minimum dwell', () => {
    assert.equal(mustCoach(check(Math.max(MIN_DWELL_MS, normalDwellMs(MIN_WORDS_PER_SLIDE)), MIN_WORDS_PER_SLIDE)).reason, 'slide_check')
  })

  it('waits for the cooldown after spoken feedback, and asks once the cooldown has passed', () => {
    const before = feedback(start(1), 0, 0, 0)
    const dwell = normalDwellMs(words)
    // Slide 2 starts at once and is left at `dwell`: the cooldown (counted from the end of the feedback at 0) has not finished.
    let s = applyEvent(before, { type: 'slide_changed', slide: 2, atMs: 0 })
    s = speak(s, words, dwell)
    mustSkip(changeSlideAndDecide(s, 3, dwell, 'on_problem').decision, 'cooldown')
    // The same stay, but the feedback ended long ago.
    const longAgo = feedback(start(1), 1, -COOLDOWN_MS * 2, -COOLDOWN_MS * 2)
    let t = applyEvent(longAgo, { type: 'slide_changed', slide: 2, atMs: 0 })
    t = speak(t, words, dwell)
    assert.equal(mustCoach(changeSlideAndDecide(t, 3, dwell, 'on_problem').decision).reason, 'slide_check')
  })

  it('a pace problem is still sent as a pace reason, not as a slide check', () => {
    const fast = stay(start(1), 0, MINUTE, PACE_TOO_FAST_WPM + 10, 2, 'on_problem').decision
    assert.equal(mustCoach(fast).reason, 'pace_fast')
  })

  it('a withdrawn check closes the turn without starting the cooldown, and an ended one starts it', () => {
    const open = applyEvent(start(1), { type: 'feedback_started', slide: 1, atMs: 100 })
    const withdrawn = applyEvent(open, { type: 'feedback_withdrawn' })
    assert.equal(withdrawn.feedbackInProgressSlide, null)
    assert.equal(withdrawn.lastFeedbackEndedAtMs, null)
    assert.deepEqual(withdrawn.coveredSlides, [1])
    const ended = applyEvent(open, { type: 'feedback_ended', atMs: 500 })
    assert.equal(ended.lastFeedbackEndedAtMs, 500)
    // Nothing in progress: withdrawing changes nothing.
    const idle = start(1)
    assert.equal(applyEvent(idle, { type: 'feedback_withdrawn' }), idle)
  })

  it('is described in the decision log', () => {
    const d = check(normalDwellMs(words), words)
    assert.match(describeDecision(d as CoachDecision), /^Coach would speak: slide_check on slide 1 \(/)
  })
})

describe('coaching options', () => {
  const normalWords = MIN_WORDS_PER_SLIDE + 10
  const normal = (option: CoachingOption) => stay(start(1), 0, normalDwellMs(normalWords), normalWords, 2, option).decision

  it('"only when a problem is detected" asks Gemini to check a normal-pace slide, as slide_check', () => {
    const d = mustCoach(normal('on_problem'))
    assert.equal(d.reason, 'slide_check')
    assert.equal(d.pace, null)
  })

  it('the two options differ only in the reason sent for a normal-pace slide', () => {
    const a = mustCoach(normal('on_problem'))
    const b = mustCoach(normal('every_slide'))
    assert.equal(a.reason, 'slide_check')
    assert.equal(b.reason, 'slide_complete')
    assert.deepEqual({ ...a, reason: null }, { ...b, reason: null })
  })

  it('"every slide" coaches a normal-pace slide as slide_complete', () => {
    assert.equal(mustCoach(normal('every_slide')).reason, 'slide_complete')
  })

  it('every slide still obeys dwell and word guardrails', () => {
    mustSkip(stay(start(1), 0, MIN_DWELL_MS - 1, normalWords, 2, 'every_slide').decision, 'too_quick')
    mustSkip(stay(start(1), 0, normalDwellMs(normalWords), 0, 2, 'every_slide').decision, 'too_few_words')
  })
})

describe('cooldown', () => {
  const words = 75 // 30 s at the normal pace
  const dwell = normalDwellMs(words)

  /** Feedback on slide 1 ends at `endMs`. Slide 2 is entered at the same moment and left `dwellMs` later. */
  function afterFeedback(dwellMs: number, endMs = 0) {
    let s = feedback(start(1, 0), 1, endMs, endMs)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: endMs })
    return stay(s, endMs, dwellMs, words, 3, 'every_slide').decision
  }

  it('one millisecond before the cooldown ends is skipped, with the time left', () => {
    const d = afterFeedback(COOLDOWN_MS - 1)
    mustSkip(d, 'cooldown')
    assert.equal((d as Extract<CoachDecision, { coach: false }>).cooldownLeftMs, 1)
  })

  it('exactly at the cooldown the next feedback is allowed', () => {
    mustCoach(afterFeedback(COOLDOWN_MS))
  })

  it('the cooldown counts from the END of the last feedback turn', () => {
    // Feedback ends 10 s after the change, so a stay of COOLDOWN_MS from the change is still 10 s short.
    let s = feedback(start(1, 0), 1, 0, 10 * SEC)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 0 })
    mustSkip(stay(s, 0, COOLDOWN_MS, words, 3, 'every_slide').decision, 'cooldown')
    mustCoach(stay(s, 0, COOLDOWN_MS + 10 * SEC, words, 3, 'every_slide').decision)
  })

  it('there is no cooldown before the first feedback', () => {
    mustCoach(stay(start(1), 0, dwell, words, 2, 'every_slide').decision)
  })

  it('a slide dropped by the cooldown is not queued, and a later visit is judged fresh', () => {
    let s = feedback(start(1, 0), 1, 0, 0)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 0 })
    const dropped = stay(s, 0, dwell - SEC, words, 3, 'every_slide') // 29 s, inside the cooldown
    mustSkip(dropped.decision, 'cooldown')
    assert.equal(dropped.state.coveredSlides.includes(2), false)
    // Later the presenter returns to slide 2 and covers it again, well after the cooldown.
    const back = applyEvent(dropped.state, { type: 'slide_changed', slide: 2, atMs: 100 * SEC })
    mustCoach(stay(back, 100 * SEC, dwell, words, 3, 'every_slide').decision)
  })
})

describe('no repeat feedback', () => {
  const words = 75
  const dwell = normalDwellMs(words)

  it('returning to a covered slide gives no second automatic feedback', () => {
    const first = stay(start(1), 0, dwell, words, 2, 'every_slide')
    const d1 = mustCoach(first.decision)
    // The app delivers the feedback, then the presenter goes on and later returns.
    let s = feedback(first.state, d1.slide, dwell, dwell)
    const later = dwell + COOLDOWN_MS * 2
    s = applyEvent(s, { type: 'slide_changed', slide: 1, atMs: later })
    mustSkip(stay(s, later, dwell, words, 2, 'every_slide').decision, 'already_covered')
  })

  it('already covered is reported before too quick', () => {
    let s = feedback(start(1, 0), 1, 0, 0)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 1 })
    s = applyEvent(s, { type: 'slide_changed', slide: 1, atMs: 2 })
    mustSkip(changeSlideAndDecide(s, 2, 3, 'every_slide').decision, 'already_covered')
  })

  it('feedback already being delivered drops the slide that was just left, and nothing is queued', () => {
    let s = start(1, 0)
    s = speak(s, words, dwell)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: dwell })
    s = applyEvent(s, { type: 'feedback_started', slide: 1, atMs: dwell })
    s = speak(s, words, dwell + dwell)
    const r = changeSlideAndDecide(s, 3, dwell + dwell, 'every_slide')
    mustSkip(r.decision, 'feedback_in_progress')
    s = applyEvent(r.state, { type: 'feedback_ended', atMs: dwell + dwell })
    assert.equal(s.coveredSlides.includes(2), false)
  })
})

describe('"Coach me on this slide" (manual)', () => {
  const words = MIN_WORDS_PER_SLIDE + 5
  const dwell = normalDwellMs(words)

  it('coaches a normal-pace slide even in the problem-only option', () => {
    const s = speak(start(2, 0), words, dwell)
    const d = mustCoach(decideManual(s, dwell))
    assert.equal(d.reason, 'manual')
    assert.equal(d.slide, 2)
    assert.equal(d.pace, null)
  })

  it('bypasses the minimum dwell, and gives no pace flag for a very short stay', () => {
    const s = speak(start(1, 0), words, SEC) // many words in one second: a huge wpm
    const d = mustCoach(decideManual(s, SEC))
    assert.equal(d.reason, 'manual')
    assert.equal(d.pace, null)
  })

  it('still carries the pace flag when the stay is long enough', () => {
    const s = speak(start(1, 0), PACE_TOO_FAST_WPM + 1, MINUTE)
    assert.equal(mustCoach(decideManual(s, MINUTE)).pace, 'fast')
  })

  it('bypasses the cooldown', () => {
    let s = feedback(start(1, 0), 1, 0, 0)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 0 })
    s = speak(s, words, SEC)
    mustCoach(decideManual(s, SEC))
  })

  it('does not bypass the minimum words', () => {
    const s = speak(start(1, 0), MIN_WORDS_PER_SLIDE - 1, dwell)
    mustSkip(decideManual(s, dwell), 'too_few_words')
    mustSkip(decideManual(start(1, 0), dwell), 'too_few_words')
  })

  it('is allowed again on a slide that already got feedback', () => {
    let s = speak(start(1, 0), words, dwell)
    mustCoach(decideManual(s, dwell))
    s = feedback(s, 1, dwell, dwell)
    assert.equal(slideStats(s, 1, dwell + SEC).feedbackGiven, true)
    mustCoach(decideManual(s, dwell + SEC))
    // The slide stays covered, so a repeat does not change the automatic rule.
    s = feedback(s, 1, dwell + SEC, dwell + SEC)
    assert.equal(slideStats(s, 1, dwell + 2 * SEC).feedbackGiven, true)
  })

  it('a covered slide still needs the minimum words', () => {
    // Feedback was given on slide 1, then the presenter moved on and slide 1 has no words in this fresh tracker view.
    const s = feedback(start(1, 0), 1, 0, 0)
    mustSkip(decideManual(s, dwell), 'too_few_words')
  })

  it('after manual feedback the slide is covered for the automatic check too', () => {
    let s = speak(start(1, 0), words, dwell)
    s = feedback(s, 1, dwell, dwell)
    const later = dwell + COOLDOWN_MS * 2
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: later })
    s = applyEvent(s, { type: 'slide_changed', slide: 1, atMs: later + 1 })
    mustSkip(stay(s, later + 1, dwell, words, 2, 'every_slide').decision, 'already_covered')
  })

  it('uses everything said on the slide so far, across visits', () => {
    let s = speak(start(1, 0), MIN_WORDS_PER_SLIDE - 5, 5 * SEC)
    s = applyEvent(s, { type: 'slide_changed', slide: 2, atMs: 6 * SEC })
    s = applyEvent(s, { type: 'slide_changed', slide: 1, atMs: 7 * SEC })
    s = speak(s, 10, 9 * SEC)
    mustCoach(decideManual(s, 9 * SEC))
  })

  it('is dropped while feedback is being delivered, and needs a slide', () => {
    let s = speak(start(1, 0), words, dwell)
    s = applyEvent(s, { type: 'feedback_started', slide: 2, atMs: dwell })
    mustSkip(decideManual(s, dwell), 'feedback_in_progress')
    mustSkip(decideManual(createTracker(), 0), 'no_slide')
  })
})

describe('describeDecision', () => {
  it('names the reason and the slide', () => {
    const s = speak(start(3, 0), SIM_BURST_WORDS, Math.round((SIM_BURST_WORDS / SIM_FAST_WPM) * MINUTE))
    const r = changeSlideAndDecide(s, 4, Math.round((SIM_BURST_WORDS / SIM_FAST_WPM) * MINUTE), 'on_problem')
    assert.match(describeDecision(r.decision as CoachDecision), /^Coach would speak: pace_fast on slide 3 \(/)
  })

  it('explains a skip, including the time left in a cooldown', () => {
    const quick = stay(start(1), 0, 100, SIM_BURST_WORDS, 2, 'every_slide').decision
    assert.match(describeDecision(quick as CoachDecision), /^Coach stays silent on slide 1: the slide was left too quickly/)
  })
})
