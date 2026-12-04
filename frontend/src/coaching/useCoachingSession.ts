import { useCallback, useEffect, useReducer, useState } from 'react'
import { FIXTURE_TRANSCRIPT_WORDS } from '../fixtures'
import type { SetupData } from '../setup/SetupPage'
import type { CoachingOption } from './coachingConfig'
import { CoachingSession } from './coachingSession'
import { backendProvider, fixtureProvider } from './feedbackProviders'

const MS_PER_MINUTE = 60_000
const MS_PER_SECOND = 1000

/** Hands out the fixture transcript's words in order, starting again at the top when they run out. */
class WordSource {
  private next = 0

  take(count: number): string[] {
    const words: string[] = []
    for (let i = 0; i < count; i += 1) {
      words.push(FIXTURE_TRANSCRIPT_WORDS[this.next % FIXTURE_TRANSCRIPT_WORDS.length] ?? '')
      this.next += 1
    }
    return words
  }

  reset() {
    this.next = 0
  }
}

/** The session clock. In fixture mode only the simulation buttons move it. Otherwise it is real time since the page opened. */
class SessionClock {
  private simMs = 0
  private readonly openedAt = performance.now()
  fixture: boolean

  constructor(fixture: boolean) {
    this.fixture = fixture
  }

  now(): number {
    return this.fixture ? this.simMs : performance.now() - this.openedAt
  }

  advance(ms: number): number {
    this.simMs += ms
    return this.simMs
  }

  resetSim() {
    this.simMs = 0
  }

  setFixture(fixture: boolean) {
    this.fixture = fixture
  }
}

/**
 * Owns the Live coaching session for the Presentation page.
 * Fixture mode: a simulated clock and fixed fixture replies, with no backend call.
 * Otherwise: a real clock and replies from /api/coach/feedback (untested live).
 * No microphone, no audio and no text to speech here. Comments go to a stub that reports "would speak".
 */
export function useCoachingSession(setup: SetupData, fixtureMode: boolean, firstSlide: number) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [clock] = useState(() => new SessionClock(fixtureMode))
  const [words] = useState(() => new WordSource())
  const [session] = useState(
    () =>
      new CoachingSession({
        firstSlide,
        provider: fixtureMode ? fixtureProvider() : backendProvider(setup),
        now: () => clock.now(),
        onChange: rerender,
      }),
  )

  // Fixture mode can be switched while the page is open, so the provider and the clock follow it.
  useEffect(() => {
    clock.setFixture(fixtureMode)
    session.configure(fixtureMode ? fixtureProvider() : backendProvider(setup), () => clock.now())
  }, [clock, session, fixtureMode, setup])

  const slideChanged = useCallback((slide: number) => session.slideChanged(slide, clock.now()), [session, clock])
  const coachMe = useCallback(() => session.coachMe(clock.now()), [session, clock])
  const setOption = useCallback((option: CoachingOption) => session.setOption(option), [session])

  /** Simulation only: the presenter says the next `count` fixture words at `wpm`, so the simulated clock moves on by that time. */
  const addWords = useCallback(
    (count: number, wpm: number) => session.words(count, clock.advance(Math.round((count / wpm) * MS_PER_MINUTE)), words.take(count)),
    [session, clock, words],
  )
  const wait = useCallback(
    (seconds: number) => {
      clock.advance(seconds * MS_PER_SECOND)
      rerender()
    },
    [clock],
  )
  const reset = useCallback(
    (slide: number) => {
      clock.resetSim()
      words.reset()
      session.reset(slide)
    },
    [session, clock, words],
  )
  /** End Presentation: stops the session and returns the coaching summary. */
  const end = useCallback(() => session.end(clock.now()), [session, clock])

  return { session, clockMs: clock.now(), slideChanged, coachMe, setOption, addWords, wait, reset, end }
}

export type CoachingSessionApi = ReturnType<typeof useCoachingSession>
