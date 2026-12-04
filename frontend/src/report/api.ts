import type { LiveCoachingPayload } from '../coaching/coachingResult'
import { request, type Persona, type Slide } from '../feasibility/api'
import type { QaSource } from '../qa/transcript'

export type CategoryKey = 'content' | 'clarity' | 'audienceReadiness' | 'qaPerformance'

export interface Category {
  score: number
  feedback: string
  evidence: string[]
}

/** The validated report from POST /api/evaluate. overallScore and delivery are added by the backend, not by Gemini. */
export interface Report {
  persona: Persona
  overallScore: number
  categories: Record<CategoryKey, Category>
  delivery: { assessed: boolean; wordsPerMinute: number | null; note: string }
  strengths: string[]
  weaknesses: string[]
  improvements: { action: string; why: string }[]
  qaFeedback: { question: string; answerSummary: string; assessment: string }[]
  summary: string
  /** Live coaching sessions only. Not scored and not part of overallScore. */
  liveCoaching?: LiveCoachingSection
}

export type CoachingChange = 'improved' | 'no_change' | 'worse' | 'not_enough_data'

export interface LiveCoachingSection {
  summary: string
  flagged: string[]
  paceAfterFeedback: { change: CoachingChange; note: string }
  clarityAfterFeedback: { change: CoachingChange; note: string }
  evidence: string[]
}

export interface EvaluateResponse {
  report: Report
  /** busyRetries: how often Gemini was busy and the backend waited and retried. Only known once the report has arrived. */
  meta: {
    fixture: boolean
    model: string
    attempts: number
    busyRetries?: number
    qaSource: QaSource
    liveCoaching?: boolean
    /** Sizes, token counts and timings of this run. Counts only, never content. */
    diagnostics?: unknown
  }
}

export interface EvaluateRequest {
  persona: Persona
  background: string
  slides: Slide[]
  presentationTranscript: string
  durationSecs: number
  wordsPerMinute: number | null
  qaTranscript: string
  qaSource: QaSource
  /** Synthetic session: the backend validates the fixture report instead of calling Gemini. */
  fixture: boolean
  /** Live coaching sessions only. Left out for Silent mode, so its request is unchanged. */
  liveCoaching?: LiveCoachingPayload
}

export const evaluateSession = (body: EvaluateRequest) =>
  request<EvaluateResponse>('/api/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

export interface Preflight {
  backend: boolean
  env: { ELEVENLABS_API_KEY: boolean; ELEVENLABS_AGENT_ID: boolean; GEMINI_API_KEY: boolean; GEMINI_MODEL: boolean }
  ready: { transcription: boolean; voiceQa: boolean; report: boolean }
}

export const getPreflight = () => request<Preflight>('/api/preflight')

export interface Credits {
  tier: string | null
  status: string | null
  used: number | null
  limit: number | null
  remaining: number | null
  resetsAt: string | null
}

/** Reads the ElevenLabs credit balance. Uses no credits, but only runs on a click. */
export const getElevenLabsCredits = () => request<Credits>('/api/preflight/elevenlabs-credits')
