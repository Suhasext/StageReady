// Turns the end of a Live coaching session into what the rest of the app needs: a presentation result for the Q&A
// and the report, and the optional `liveCoaching` field for /api/evaluate. Pure code, no network.

import type { ScribeWord, TranscribeResult } from '../feasibility/api.ts'
import type { CoachingOption } from './coachingConfig.ts'
import type { CoachReason } from './coachingGuardrails.ts'
import type { CoachingSummary } from './coachingSession.ts'

const MS_PER_SECOND = 1000

/** Where the presentation transcript came from. Shown on the page, so a fixture run never passes for a real one. */
export type TranscriptSource = 'simulated words' | 'fixture transcript' | 'batch transcript'

/** The coaching part of the session, held in App state between End Presentation and the report. */
export interface CoachingResult {
  summary: CoachingSummary
  transcriptSource: TranscriptSource
}

/** The body field sent to /api/evaluate. Matches backend/src/liveCoachingReport.ts. */
export interface LiveCoachingPayload {
  option: CoachingOption
  comments: { slide: number; reason: CoachReason; comment: string; atSecs: number | null }[]
  slides: { slide: number; words: number; dwellSecs: number; wordsPerMinute: number | null }[]
}

/** A Scribe-shaped result from the simulated words, with evenly spaced, synthetic word times over `durationMs`. */
function simulatedTranscription(tokens: string[], durationMs: number): TranscribeResult {
  const step = tokens.length > 0 ? durationMs / MS_PER_SECOND / tokens.length : 0
  const words: ScribeWord[] = []
  tokens.forEach((text, i) => {
    const start = Number((i * step).toFixed(3))
    words.push({ text, type: 'word', start, end: Number((start + step * 0.8).toFixed(3)), logprob: null })
    if (i < tokens.length - 1) words.push({ text: ' ', type: 'spacing', start: null, end: null, logprob: null })
  })
  return {
    model: 'simulated (Live coaching fixture)',
    text: tokens.join(' '),
    languageCode: 'en',
    languageProbability: null,
    audioDurationSecs: durationMs / MS_PER_SECOND,
    upstreamMs: 0,
    upload: { mimeType: 'none (simulated)', bytes: 0 },
    fieldsReceived: { response: ['text', 'words'], word: ['end', 'start', 'text', 'type'] },
    words,
  }
}

/** What Silent mode's buildResult takes. Repeated here so this file does not import the Silent presentation code. */
export interface BuildArgs {
  title: string
  transcription: TranscribeResult
  durationMs: number
  recording: null
  fixture: boolean
}

/**
 * Fixture mode only. The transcript is the simulated words in order, over the simulated duration. With no simulated
 * words it is the fixture transcript and its own duration, as in Silent mode's fixture run.
 * `build` is Silent mode's buildResult, passed in so this file stays free of runtime imports.
 */
export function buildCoachingPresentation<P>(args: {
  title: string
  summary: CoachingSummary
  fixtureTranscription: () => TranscribeResult
  build: (a: BuildArgs) => P
}): { presentation: P; coaching: CoachingResult } {
  const { summary } = args
  const simulated = summary.tokens.length > 0 && summary.endedAtMs > 0
  const transcription = simulated ? simulatedTranscription(summary.tokens, summary.endedAtMs) : args.fixtureTranscription()
  const durationMs = simulated ? summary.endedAtMs : (transcription.audioDurationSecs ?? 0) * MS_PER_SECOND
  const presentation = args.build({ title: args.title, transcription, durationMs, recording: null, fixture: true })
  return { presentation, coaching: { summary, transcriptSource: simulated ? 'simulated words' : 'fixture transcript' } }
}

/** The coaching log and per-slide stats for /api/evaluate. Comments that failed carry an empty text. */
export function liveCoachingPayload(result: CoachingResult): LiveCoachingPayload {
  const { summary } = result
  return {
    option: summary.option,
    comments: summary.comments.map((c) => ({ slide: c.slide, reason: c.reason, comment: c.speak ? c.comment : '', atSecs: c.atMs / MS_PER_SECOND })),
    slides: summary.slides.map((s) => ({ slide: s.slide, words: s.words, dwellSecs: s.dwellMs / MS_PER_SECOND, wordsPerMinute: s.wpm })),
  }
}
