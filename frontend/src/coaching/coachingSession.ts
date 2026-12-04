// The Live coaching session logic (PRD FR-11 to FR-13). No React, no network, no clock of its own, no audio.
// It wires the guardrail tracker to a feedback provider (a fixture or the backend), keeps the decision log and the
// coaching log, and hands each comment to a voice stub. Time is passed in by the caller, so it runs on a simulated or a real clock.

import {
  DEFAULT_COACHING_OPTION,
  SLIDE_ASSIGNMENT_METHOD,
  type CoachingOption,
  type SlideAssignmentMethod,
} from './coachingConfig.ts'
import {
  applyEvent,
  changeSlideAndDecide,
  createTracker,
  decideManual,
  describeDecision,
  slideStats,
  type CoachDecision,
  type CoachReason,
  type PaceFlag,
  type TrackerState,
} from './coachingGuardrails.ts'

/** What the coach is asked about: one finished slide. */
export interface CoachRequest {
  slide: number
  reason: CoachReason
  /** Which problem the app measured, if any. */
  pace: PaceFlag | null
  words: number
  dwellMs: number
  wpm: number | null
  /** The words spoken on the slide, as the arrival-time method assigned them. Empty in the simulation. */
  spokenText: string
}

export interface CoachReply {
  /** False means the coach has nothing useful to add, so the app stays silent. */
  speak: boolean
  comment: string
  source: 'fixture' | 'gemini'
}

export type FeedbackProvider = (request: CoachRequest) => Promise<CoachReply>

/** Text to speech is not connected yet. This stub only reports that the comment would have been spoken. */
/**
 * Says a comment aloud. The fixture stub answers 'would speak' at once. The real player resolves when the audio ends
 * ('spoken'), is cut off by End Presentation ('stopped'), or fails ('voice failed', the text comment still shows).
 */
export type VoiceOutcome = 'would speak' | 'spoken' | 'stopped' | 'voice failed'
export type VoiceStub = (text: string) => VoiceOutcome | Promise<VoiceOutcome>
export const speakStub: VoiceStub = () => 'would speak'

/** One coaching comment. This is the coaching log that step 5 will send to the report. */
export interface CoachingLogEntry {
  id: number
  slide: number
  reason: CoachReason
  /** The comment text. Empty when the coach had nothing to add or the request failed. */
  comment: string
  speak: boolean
  source: 'fixture' | 'gemini' | 'error'
  error: string | null
  /** 'would speak' once text to speech exists. 'silent' when nothing was or would be spoken. */
  /** 'speaking' while the audio plays. 'silent' when nothing was or would be spoken. */
  voice: VoiceOutcome | 'speaking' | 'silent'
  /** Session clock when the guardrails decided to coach. */
  decidedAtMs: number
  /** Session clock when the comment arrived. */
  atMs: number
}

export interface DecisionEntry {
  id: number
  atMs: number
  trigger: 'slide change' | 'Coach me'
  decision: CoachDecision
  text: string
}

/** Per-slide words and pace at the end of the presentation, from the guardrail tracker (arrival-time assignment). */
export interface SlideSummary {
  slide: number
  words: number
  dwellMs: number
  wpm: number | null
}

/** What End Presentation hands to the rest of the app. Held in React state only. */
export interface CoachingSummary {
  option: CoachingOption
  /** Oldest first. */
  comments: CoachingLogEntry[]
  slides: SlideSummary[]
  /** Every spoken word in arrival order. Empty when nothing was said. */
  tokens: string[]
  endedAtMs: number
}

/**
 * The time a word is filed under, by slide assignment method. With "arrival" it is when the word arrived, so it goes to
 * the slide showing at that moment. The word times from Scribe are not used. Other methods are not built yet.
 */
export function wordEventTime(method: SlideAssignmentMethod, arrivalMs: number): number {
  if (method === 'arrival') return arrivalMs
  throw new Error(`The slide assignment method "${method}" is not built yet. Only "arrival" is.`)
}

export interface SessionOptions {
  provider: FeedbackProvider
  /** The session clock now, in milliseconds. Used to time the end of a feedback turn. */
  now: () => number
  voice?: VoiceStub
  method?: SlideAssignmentMethod
  onChange?: () => void
}

export class CoachingSession {
  tracker: TrackerState
  option: CoachingOption = DEFAULT_COACHING_OPTION
  /** Newest first. Every decision, including the ones where the coach stays silent. */
  decisions: DecisionEntry[] = []
  /** Newest first. Only comments, for the coaching log. */
  comments: CoachingLogEntry[] = []
  /** True while a comment is being fetched. */
  pending = false
  /** True while a comment is being spoken. New automatic feedback waits; words heard now may be the coach's own voice. */
  speaking = false
  /** Session clock when the last comment's audio ended. Null before the first one. */
  lastSpeechEndMs: number | null = null
  provider: FeedbackProvider
  now: () => number
  voice: VoiceStub
  method: SlideAssignmentMethod
  onChange: () => void

  private spoken = new Map<number, string[]>()
  /** Every spoken word in the order it arrived. The presentation transcript is built from it at the end. */
  private allTokens: string[] = []
  /** True after End Presentation. Nothing more is tracked, and a reply still on its way is dropped. */
  ended = false
  private epoch = 0
  private nextId = 1

  constructor(options: SessionOptions & { firstSlide: number }) {
    this.provider = options.provider
    this.now = options.now
    this.voice = options.voice ?? speakStub
    this.method = options.method ?? SLIDE_ASSIGNMENT_METHOD
    this.onChange = options.onChange ?? (() => {})
    this.tracker = applyEvent(createTracker(), { type: 'slide_changed', slide: options.firstSlide, atMs: 0 })
  }

  /** Starts over on `firstSlide` at time zero. A reply that is still on its way is ignored. */
  reset(firstSlide: number) {
    this.epoch += 1
    this.tracker = applyEvent(createTracker(), { type: 'slide_changed', slide: firstSlide, atMs: 0 })
    this.decisions = []
    this.comments = []
    this.pending = false
    this.speaking = false
    this.lastSpeechEndMs = null
    this.spoken = new Map()
    this.allTokens = []
    this.ended = false
    this.onChange()
  }

  /**
   * End Presentation. Stops all tracking. A comment that is still being fetched is dropped, and its slide stays covered.
   * Returns what the report needs: the option, the comments in time order, and per-slide words and pace at `atMs`.
   */
  end(atMs: number): CoachingSummary {
    this.epoch += 1
    this.pending = false
    this.speaking = false
    this.ended = true
    // A comment whose audio was cut off by End Presentation.
    this.comments = this.comments.map((c) => (c.voice === 'speaking' ? { ...c, voice: 'stopped' } : c))
    const slides = [...new Set(this.tracker.visits.map((v) => v.slide))]
      .sort((a, b) => a - b)
      .map((slide) => {
        const s = slideStats(this.tracker, slide, atMs)
        return { slide, words: s.words, dwellMs: s.dwellMs, wpm: s.wpm }
      })
    this.onChange()
    return { option: this.option, comments: [...this.comments].reverse(), slides, tokens: [...this.allTokens], endedAtMs: atMs }
  }

  setOption(option: CoachingOption) {
    this.option = option
    this.onChange()
  }

  /** Swaps where comments come from and which clock is used, for example when fixture mode is switched. */
  configure(provider: FeedbackProvider, now: () => number) {
    this.provider = provider
    this.now = now
  }

  /** The presenter moved to `slide` (1-based) at `atMs`. May start a comment for the slide that was left. */
  slideChanged(slide: number, atMs: number) {
    if (this.ended) return
    const result = changeSlideAndDecide(this.tracker, slide, atMs, this.option)
    this.tracker = result.state
    if (result.decision) this.handle('slide change', result.decision, atMs)
    else this.onChange()
  }

  /**
   * Words arrived. `count` is how many, `tokens` are the words themselves when they are known. They go to the slide
   * that the chosen assignment method picks. With "arrival" that is the slide showing at `arrivalMs`.
   */
  words(count: number, arrivalMs: number, tokens: readonly string[] = []) {
    if (this.ended) return
    const atMs = wordEventTime(this.method, arrivalMs)
    this.tracker = applyEvent(this.tracker, { type: 'words', count, atMs })
    this.allTokens.push(...tokens)
    if (tokens.length > 0) {
      let slide: number | null = null
      for (const v of this.tracker.visits) if (v.enterMs <= atMs) slide = v.slide
      if (slide !== null) this.spoken.set(slide, [...(this.spoken.get(slide) ?? []), ...tokens])
    }
    this.onChange()
  }

  /** "Coach me on this slide". It bypasses the problem check, the dwell and the cooldown, and still needs the minimum words. */
  coachMe(atMs: number) {
    if (this.ended) return
    this.handle('Coach me', decideManual(this.tracker, atMs), atMs)
  }

  private handle(trigger: DecisionEntry['trigger'], decision: CoachDecision, atMs: number) {
    this.decisions = [{ id: this.nextId++, atMs, trigger, decision, text: describeDecision(decision) }, ...this.decisions]
    if (!decision.coach) {
      this.onChange()
      return
    }
    // The slide counts as covered from now on, and no other comment starts until this one is done.
    this.tracker = applyEvent(this.tracker, { type: 'feedback_started', slide: decision.slide, atMs })
    this.pending = true
    const epoch = this.epoch
    const request: CoachRequest = {
      slide: decision.slide,
      reason: decision.reason,
      pace: decision.pace,
      words: decision.words,
      dwellMs: decision.dwellMs,
      wpm: decision.wpm,
      spokenText: (this.spoken.get(decision.slide) ?? []).join(' '),
    }
    this.onChange()
    let promise: Promise<CoachReply>
    try {
      promise = this.provider(request)
    } catch (err) {
      promise = Promise.reject(err)
    }
    promise.then(
      (reply) => this.finish(epoch, request, atMs, reply, null),
      (err: unknown) => this.finish(epoch, request, atMs, null, err instanceof Error ? err.message : 'The coach could not be reached.'),
    )
  }

  private finish(epoch: number, request: CoachRequest, decidedAtMs: number, reply: CoachReply | null, error: string | null) {
    if (epoch !== this.epoch) return
    const atMs = Math.max(decidedAtMs, this.now())
    this.pending = false
    const comment = reply?.speak ? reply.comment : ''
    const entry: CoachingLogEntry = {
      id: this.nextId++,
      slide: request.slide,
      reason: request.reason,
      comment,
      speak: Boolean(reply?.speak),
      source: reply ? reply.source : 'error',
      error,
      voice: comment ? 'speaking' : 'silent',
      decidedAtMs,
      atMs,
    }
    this.comments = [entry, ...this.comments]
    if (!comment) {
      // A slide check that found nothing to say gave the presenter no feedback, so it does not start the cooldown. Otherwise a quiet
      // check on one slide would block the check on the next. Every other empty or failed answer ends the turn, and the cooldown starts now.
      const quietCheck = request.reason === 'slide_check' && reply !== null
      this.tracker = applyEvent(this.tracker, quietCheck ? { type: 'feedback_withdrawn' } : { type: 'feedback_ended', atMs })
      this.onChange()
      return
    }
    // The text shows at once. The feedback turn, and so the cooldown, ends when the audio ends.
    this.speaking = true
    this.onChange()
    let outcome: Promise<VoiceOutcome>
    try {
      outcome = Promise.resolve(this.voice(comment))
    } catch {
      outcome = Promise.resolve('voice failed')
    }
    outcome.then(
      (voice) => this.endSpeech(epoch, entry.id, voice),
      () => this.endSpeech(epoch, entry.id, 'voice failed'),
    )
  }

  private endSpeech(epoch: number, id: number, voice: VoiceOutcome) {
    if (epoch !== this.epoch) return
    this.speaking = false
    this.lastSpeechEndMs = this.now()
    this.tracker = applyEvent(this.tracker, { type: 'feedback_ended', atMs: this.lastSpeechEndMs })
    this.comments = this.comments.map((c) => (c.id === id ? { ...c, voice } : c))
    this.onChange()
  }
}
