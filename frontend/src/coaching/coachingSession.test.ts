// Tests for the coaching session: guardrails, a fake feedback provider, the coaching log and the voice stub. No network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { COACHING_COOLDOWN_SECONDS, MIN_WORDS_PER_SLIDE, SIM_BURST_WORDS, SIM_FAST_WPM, SIM_NORMAL_WPM, SIM_SHORT_WORDS } from './coachingConfig.ts'
import { CoachingSession, wordEventTime, type CoachReply, type CoachRequest, type FeedbackProvider } from './coachingSession.ts'

const MINUTE = 60_000
const SEC = 1000
/** Time it takes to say `words` words at `wpm`. */
const spanMs = (words: number, wpm: number) => Math.round((words / wpm) * MINUTE)

/** A fake provider whose replies the test resolves by hand. */
function manualProvider() {
  const requests: CoachRequest[] = []
  const waiting: { resolve: (r: CoachReply) => void; reject: (e: Error) => void }[] = []
  const provider: FeedbackProvider = (request) => {
    requests.push(request)
    return new Promise<CoachReply>((resolve, reject) => waiting.push({ resolve, reject }))
  }
  return { provider, requests, resolve: (i: number, r: Partial<CoachReply> = {}) => waiting[i]?.resolve({ speak: true, comment: 'On that slide, slow down.', source: 'fixture', ...r }), reject: (i: number, message: string) => waiting[i]?.reject(new Error(message)) }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

function setup(clock = { ms: 0 }) {
  const p = manualProvider()
  const spoken: string[] = []
  const session = new CoachingSession({
    firstSlide: 1,
    provider: p.provider,
    now: () => clock.ms,
    voice: (text) => {
      spoken.push(text)
      return 'would speak'
    },
  })
  return { session, p, spoken, clock }
}

/** The presenter says `words` words at `wpm` on the current slide, then moves to `next`. Returns the time of the change. */
function speakThenMove(s: ReturnType<typeof setup>, startMs: number, words: number, wpm: number, next: number, tokens: string[] = []) {
  const end = startMs + spanMs(words, wpm)
  s.session.words(words, end, tokens)
  s.clock.ms = end
  s.session.slideChanged(next, end)
  return end
}

describe('coaching session', () => {
  it('asks the provider once for a fast slide, logs the comment and hands it to the voice stub', async () => {
    const s = setup()
    const tokens = Array.from({ length: SIM_BURST_WORDS }, (_, i) => `w${i}`)
    speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2, tokens)
    assert.equal(s.p.requests.length, 1)
    const req = s.p.requests[0]
    assert.equal(req?.slide, 1)
    assert.equal(req?.reason, 'pace_fast')
    assert.equal(req?.pace, 'fast')
    assert.equal(req?.words, SIM_BURST_WORDS)
    assert.equal(req?.spokenText, tokens.join(' '))
    assert.equal(s.session.pending, true)

    s.p.resolve(0, { comment: 'On slide 1, slow down.', source: 'gemini' })
    await settle()
    assert.equal(s.session.pending, false)
    assert.equal(s.session.comments.length, 1)
    const c = s.session.comments[0]
    assert.equal(c?.slide, 1)
    assert.equal(c?.reason, 'pace_fast')
    assert.equal(c?.comment, 'On slide 1, slow down.')
    assert.equal(c?.source, 'gemini')
    assert.equal(c?.voice, 'would speak')
    assert.deepEqual(s.spoken, ['On slide 1, slow down.'])
  })

  it('does not call the provider when the guardrails say no', () => {
    const s = setup()
    speakThenMove(s, 0, SIM_SHORT_WORDS, SIM_NORMAL_WPM, 2) // too few words
    assert.equal(s.p.requests.length, 0)
    assert.equal(s.session.decisions[0]?.decision.coach, false)
    assert.equal(s.session.comments.length, 0)
  })

  it('stays silent and logs it when the coach says speak: false, and the slide stays covered', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    s.p.resolve(0, { speak: false, comment: 'ignored' })
    await settle()
    const c = s.session.comments[0]
    assert.equal(c?.speak, false)
    assert.equal(c?.comment, '')
    assert.equal(c?.voice, 'silent')
    assert.deepEqual(s.spoken, [])
    // Back on slide 1 later: no second automatic comment for a covered slide.
    const later = end + COACHING_COOLDOWN_SECONDS * SEC * 3
    s.clock.ms = later
    s.session.slideChanged(1, later)
    speakThenMove(s, later, SIM_BURST_WORDS, SIM_FAST_WPM, 3)
    assert.equal(s.p.requests.length, 1)
    assert.equal(s.session.decisions[0]?.decision.coach, false)
  })

  it('logs an error and does not get stuck when the provider fails', async () => {
    const s = setup()
    speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    s.p.reject(0, 'Gemini is temporarily unavailable.')
    await settle()
    assert.equal(s.session.pending, false)
    const c = s.session.comments[0]
    assert.equal(c?.source, 'error')
    assert.equal(c?.error, 'Gemini is temporarily unavailable.')
    assert.equal(c?.comment, '')
    assert.equal(c?.voice, 'silent')
    assert.deepEqual(s.spoken, [])
  })

  it('drops (does not queue) a slide change that happens while a comment is being fetched', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    // Still waiting for the first reply. The presenter moves on again after a normal stay.
    const second = end + spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.words(SIM_BURST_WORDS, second)
    s.clock.ms = second
    s.session.slideChanged(3, second)
    assert.equal(s.p.requests.length, 1)
    const decision = s.session.decisions[0]?.decision
    assert.ok(decision && !decision.coach && decision.skip === 'feedback_in_progress')
    s.p.resolve(0)
    await settle()
    assert.equal(s.p.requests.length, 1)
  })

  it('counts the cooldown from when the comment arrived', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    s.clock.ms = end + 20 * SEC // the reply takes 20 s to arrive
    s.p.resolve(0)
    await settle()
    // Slide 2: a 12 s stay would end 12 s after the reply started... but the cooldown runs from the reply at end + 20 s.
    const slide2End = end + 20 * SEC + 5 * SEC
    s.session.words(SIM_BURST_WORDS, slide2End)
    s.clock.ms = slide2End
    s.session.slideChanged(3, slide2End)
    const d = s.session.decisions[0]?.decision
    assert.ok(d && !d.coach && d.skip === 'cooldown')
    assert.equal(s.p.requests.length, 1)
  })

  it('Coach me asks with reason manual, and can be used again on the same slide', async () => {
    const s = setup()
    const at = spanMs(SIM_BURST_WORDS, SIM_NORMAL_WPM)
    s.session.words(SIM_BURST_WORDS, at, ['a', 'b'])
    s.clock.ms = at
    s.session.coachMe(at)
    assert.equal(s.p.requests[0]?.reason, 'manual')
    assert.equal(s.p.requests[0]?.spokenText, 'a b')
    s.p.resolve(0)
    await settle()
    s.session.coachMe(at + SEC)
    assert.equal(s.p.requests.length, 2)
    assert.equal(s.p.requests[1]?.reason, 'manual')
    s.p.resolve(1)
    await settle()
    assert.equal(s.session.comments.length, 2)
  })

  it('Coach me with too few words does not call the provider', () => {
    const s = setup()
    s.session.words(MIN_WORDS_PER_SLIDE - 1, 5 * SEC)
    s.session.coachMe(6 * SEC)
    assert.equal(s.p.requests.length, 0)
    const d = s.session.decisions[0]?.decision
    assert.ok(d && !d.coach && d.skip === 'too_few_words')
  })

  it('both options ask about a normal-pace slide: the problem-only option as a slide check, every slide as slide_complete', () => {
    const a = setup()
    speakThenMove(a, 0, SIM_BURST_WORDS, SIM_NORMAL_WPM, 2)
    assert.equal(a.p.requests.length, 1)
    assert.equal(a.p.requests[0]?.reason, 'slide_check')
    assert.equal(a.p.requests[0]?.pace, null)
    const b = setup()
    b.session.setOption('every_slide')
    speakThenMove(b, 0, SIM_BURST_WORDS, SIM_NORMAL_WPM, 2)
    assert.equal(b.p.requests.length, 1)
    assert.equal(b.p.requests[0]?.reason, 'slide_complete')
  })

  it('a slide check that finds nothing is logged as silent, covers the slide, speaks nothing and does not start the cooldown', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_NORMAL_WPM, 2)
    s.p.resolve(0, { speak: false, comment: '' })
    await settle()
    const c = s.session.comments[0]
    assert.equal(c?.reason, 'slide_check')
    assert.equal(c?.speak, false)
    assert.equal(c?.voice, 'silent')
    assert.deepEqual(s.spoken, [])
    assert.equal(s.session.pending, false)
    assert.equal(s.session.tracker.coveredSlides.includes(1), true)
    assert.equal(s.session.tracker.lastFeedbackEndedAtMs, null)
    // Slide 2 is left a few seconds later, well inside what the cooldown would have been, and is checked too.
    const second = speakThenMove(s, end, SIM_BURST_WORDS, SIM_NORMAL_WPM, 3)
    assert.ok(second - end < COACHING_COOLDOWN_SECONDS * SEC)
    assert.equal(s.p.requests.length, 2)
    assert.equal(s.p.requests[1]?.slide, 2)
    assert.equal(s.p.requests[1]?.reason, 'slide_check')
  })

  it('a slide check that does speak starts the cooldown from the end of the audio, as other comments do', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_NORMAL_WPM, 2)
    s.p.resolve(0, { speak: true, comment: 'On slide 1, the term latency needs a plain explanation.' })
    await settle()
    assert.deepEqual(s.spoken, ['On slide 1, the term latency needs a plain explanation.'])
    assert.notEqual(s.session.tracker.lastFeedbackEndedAtMs, null)
    speakThenMove(s, end, SIM_BURST_WORDS, SIM_NORMAL_WPM, 3)
    assert.equal(s.p.requests.length, 1, 'slide 2 was left inside the cooldown, so it was dropped')
  })

  it('a failed slide check still ends the turn and starts the cooldown, so the page never gets stuck', async () => {
    const s = setup()
    speakThenMove(s, 0, SIM_BURST_WORDS, SIM_NORMAL_WPM, 2)
    s.p.reject(0, 'Gemini is down')
    await settle()
    assert.equal(s.session.pending, false)
    assert.equal(s.session.comments[0]?.source, 'error')
    assert.notEqual(s.session.tracker.lastFeedbackEndedAtMs, null)
  })

  it('counts the extra Gemini calls: one per slide that passes the guardrails with a normal pace, none for skipped slides', async () => {
    const s = setup()
    let t = 0
    // Five slides at a normal pace, then one that is too short and one flicked past.
    for (let slide = 2; slide <= 6; slide++) {
      t = speakThenMove(s, t, SIM_BURST_WORDS, SIM_NORMAL_WPM, slide)
      s.p.resolve(s.p.requests.length - 1, { speak: false, comment: '' })
      await settle()
    }
    assert.equal(s.p.requests.length, 5)
    t = speakThenMove(s, t, SIM_SHORT_WORDS, SIM_NORMAL_WPM, 7)
    s.session.slideChanged(8, t + 100)
    assert.equal(s.p.requests.length, 5)
  })

  it('files words under the slide showing when they arrived, including late words', () => {
    const s = setup()
    s.session.words(25, 10 * SEC, ['one', 'two'])
    s.session.slideChanged(2, 12 * SEC)
    // These words were spoken on slide 1, but they arrive after the change, so arrival-time assignment gives them to slide 2.
    s.session.words(25, 13 * SEC, ['late'])
    s.session.slideChanged(3, 30 * SEC)
    s.session.coachMe(31 * SEC) // slide 3 has no words
    const slide2 = s.session.tracker.visits.filter((v) => v.slide === 2).reduce((n, v) => n + v.words, 0)
    const slide1 = s.session.tracker.visits.filter((v) => v.slide === 1).reduce((n, v) => n + v.words, 0)
    assert.equal(slide1, 25)
    assert.equal(slide2, 25)
  })

  it('reset ignores a reply that was still on its way', async () => {
    const s = setup()
    speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    s.session.reset(1)
    s.p.resolve(0)
    await settle()
    assert.equal(s.session.comments.length, 0)
    assert.equal(s.session.pending, false)
    assert.deepEqual(s.spoken, [])
  })

  it('records when the guardrails decided and when the comment arrived', async () => {
    const s = setup()
    const end = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    s.clock.ms = end + 3 * SEC
    s.p.resolve(0)
    await settle()
    assert.equal(s.session.comments[0]?.decidedAtMs, end)
    assert.equal(s.session.comments[0]?.atMs, end + 3 * SEC)
  })
})

describe('slide assignment method setting', () => {
  it('arrival files a word under its arrival time', () => {
    assert.equal(wordEventTime('arrival', 1234), 1234)
  })
  it('the methods that are not built yet refuse instead of guessing', () => {
    assert.throws(() => wordEventTime('timestamp', 1), /not built yet/)
    assert.throws(() => wordEventTime('segment', 1), /not built yet/)
  })
})

describe('End Presentation', () => {
  it('returns the comments oldest first, per-slide stats, and every word in order', async () => {
    const s = setup()
    const end1 = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2, ['a', 'b'])
    s.p.resolve(0, { comment: 'first' })
    await settle()
    s.session.words(SIM_BURST_WORDS, end1 + 10 * SEC, ['c'])
    s.session.coachMe(end1 + 10 * SEC)
    s.p.resolve(1, { comment: 'second' })
    await settle()
    const summary = s.session.end(end1 + 12 * SEC)
    assert.deepEqual(
      summary.comments.map((c) => c.comment),
      ['first', 'second'],
    )
    assert.deepEqual(summary.tokens, ['a', 'b', 'c'])
    assert.deepEqual(
      summary.slides.map((x) => [x.slide, x.words]),
      [
        [1, SIM_BURST_WORDS],
        [2, SIM_BURST_WORDS],
      ],
    )
    assert.equal(summary.slides[1]?.dwellMs, 12 * SEC)
    assert.equal(summary.endedAtMs, end1 + 12 * SEC)
    assert.equal(summary.option, 'on_problem')
  })

  it('stops tracking, and drops a comment that is still on its way', async () => {
    const s = setup()
    const end1 = speakThenMove(s, 0, SIM_BURST_WORDS, SIM_FAST_WPM, 2)
    assert.equal(s.session.pending, true)
    const summary = s.session.end(end1 + SEC)
    assert.equal(s.session.pending, false)
    s.p.resolve(0)
    await settle()
    assert.equal(s.session.comments.length, 0)
    assert.equal(summary.comments.length, 0)
    s.session.words(SIM_BURST_WORDS, end1 + 2 * SEC, ['late'])
    s.session.slideChanged(3, end1 + 3 * SEC)
    s.session.coachMe(end1 + 4 * SEC)
    assert.equal(s.p.requests.length, 1)
    assert.equal(s.session.tracker.visits.length, 2)
  })
})

describe('real voice playback (step 6)', () => {
  /** A voice whose audio the test finishes by hand. */
  function manualVoice() {
    const plays: { text: string; finish: (o: 'spoken' | 'stopped' | 'voice failed') => void }[] = []
    const voice = (text: string) => new Promise<'spoken' | 'stopped' | 'voice failed'>((resolve) => plays.push({ text, finish: resolve }))
    return { voice, plays }
  }

  function setupVoice() {
    const clock = { ms: 0 }
    const p = manualProvider()
    const v = manualVoice()
    const session = new CoachingSession({ firstSlide: 1, provider: p.provider, now: () => clock.ms, voice: v.voice })
    return { session, p, v, clock }
  }

  it('shows the text at once, is speaking until the audio ends, then records the outcome', async () => {
    const s = setupVoice()
    s.session.words(SIM_BURST_WORDS, spanMs(SIM_BURST_WORDS, SIM_FAST_WPM))
    s.clock.ms = spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.slideChanged(2, s.clock.ms)
    s.p.resolve(0, { comment: 'On slide 1, slow down.' })
    await settle()
    assert.equal(s.session.comments[0]?.comment, 'On slide 1, slow down.')
    assert.equal(s.session.comments[0]?.voice, 'speaking')
    assert.equal(s.session.speaking, true)
    assert.equal(s.v.plays[0]?.text, 'On slide 1, slow down.')
    s.clock.ms += 4 * SEC
    s.v.plays[0]?.finish('spoken')
    await settle()
    assert.equal(s.session.speaking, false)
    assert.equal(s.session.comments[0]?.voice, 'spoken')
    assert.equal(s.session.lastSpeechEndMs, s.clock.ms)
  })

  it('counts the cooldown from the end of the audio, not from when the text arrived', async () => {
    const s = setupVoice()
    const firstEnd = spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.words(SIM_BURST_WORDS, firstEnd)
    s.clock.ms = firstEnd
    s.session.slideChanged(2, firstEnd)
    s.p.resolve(0)
    await settle()
    // The audio plays for 20 s.
    s.clock.ms = firstEnd + 20 * SEC
    s.v.plays[0]?.finish('spoken')
    await settle()
    // Slide 2 is left COOLDOWN - 1 ms after the audio ended: still inside the cooldown.
    const leave = firstEnd + 20 * SEC + COACHING_COOLDOWN_SECONDS * SEC - 1
    s.session.words(SIM_BURST_WORDS, leave)
    s.clock.ms = leave
    s.session.slideChanged(3, leave)
    const d = s.session.decisions[0]?.decision
    assert.ok(d && !d.coach && d.skip === 'cooldown')
  })

  it('a failed voice keeps the text, records "voice failed", and ends the turn', async () => {
    const s = setupVoice()
    const end = spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.words(SIM_BURST_WORDS, end)
    s.clock.ms = end
    s.session.slideChanged(2, end)
    s.p.resolve(0, { comment: 'On slide 1, slow down.' })
    await settle()
    s.v.plays[0]?.finish('voice failed')
    await settle()
    assert.equal(s.session.comments[0]?.voice, 'voice failed')
    assert.equal(s.session.comments[0]?.comment, 'On slide 1, slow down.')
    assert.equal(s.session.speaking, false)
  })

  it('no new automatic comment starts while one is being spoken', async () => {
    const s = setupVoice()
    const end = spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.words(SIM_BURST_WORDS, end)
    s.clock.ms = end
    s.session.slideChanged(2, end)
    s.p.resolve(0)
    await settle()
    const later = end + COACHING_COOLDOWN_SECONDS * SEC * 3
    s.session.words(SIM_BURST_WORDS, later)
    s.clock.ms = later
    s.session.slideChanged(3, later)
    const d = s.session.decisions[0]?.decision
    assert.ok(d && !d.coach && d.skip === 'feedback_in_progress')
    assert.equal(s.p.requests.length, 1)
  })

  it('End Presentation while the coach speaks stops tracking, and a late audio end changes nothing', async () => {
    const s = setupVoice()
    const end = spanMs(SIM_BURST_WORDS, SIM_FAST_WPM)
    s.session.words(SIM_BURST_WORDS, end)
    s.clock.ms = end
    s.session.slideChanged(2, end)
    s.p.resolve(0)
    await settle()
    const summary = s.session.end(end + SEC)
    assert.equal(s.session.speaking, false)
    assert.equal(summary.comments.length, 1)
    s.v.plays[0]?.finish('stopped')
    await settle()
    assert.equal(s.session.comments[0]?.voice, 'stopped')
    assert.equal(summary.comments[0]?.voice, 'stopped')
  })
})