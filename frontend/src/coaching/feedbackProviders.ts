import { request } from '../feasibility/api'
import { FIXTURE_COACH_REPLIES } from '../fixtures'
import type { SetupData } from '../setup/SetupPage'
import { FEEDBACK_MAX_WORDS, FIXTURE_REPLY_DELAY_MS } from './coachingConfig'
import type { CoachReply, CoachRequest, FeedbackProvider } from './coachingSession'

/** Fixture mode: a fixed reply per reason code, after a short delay. No backend call, no Gemini, no credits. */
export function fixtureProvider(delayMs: number = FIXTURE_REPLY_DELAY_MS): FeedbackProvider {
  return async (req) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    const reply = FIXTURE_COACH_REPLIES[req.reason]
    return { speak: reply.speak, comment: reply.comment.replace('{slide}', String(req.slide)), source: 'fixture' }
  }
}

/**
 * Live mode: POST /api/coach/feedback, which asks Gemini. UNTESTED LIVE. It is only called when the guardrails decide to
 * coach, and in the Live coaching page that needs spoken words, which only the fixture simulation supplies in this step.
 */
export function backendProvider(setup: SetupData): FeedbackProvider {
  return async (req: CoachRequest): Promise<CoachReply> => {
    const slide = setup.pdf.slides.find((s) => s.page === req.slide)
    const res = await request<{ speak: boolean; comment: string }>('/api/coach/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        persona: setup.persona,
        background: setup.background,
        slide: { page: req.slide, text: slide?.text ?? '' },
        spokenText: req.spokenText,
        dwellSecs: req.dwellMs / 1000,
        words: req.words,
        wordsPerMinute: req.wpm,
        reason: req.reason,
        maxFeedbackWords: FEEDBACK_MAX_WORDS,
      }),
    })
    return { speak: res.speak, comment: res.comment, source: 'gemini' }
  }
}
