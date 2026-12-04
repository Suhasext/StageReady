// SYNTHETIC fixtures from /fixtures. Fixture mode replays these instead of calling ElevenLabs.
import coachFeedback from '../../fixtures/coach-feedback.json'
import presentation from '../../fixtures/presentation-transcript.json'
import qa from '../../fixtures/qa-transcript.json'
import slideSet from '../../fixtures/slides.json'
import type { ConversationHistory, HistoryTurn, ScribeWord, Slide, TranscribeResult } from './feasibility/api'

/** Default for the fixture-mode toggle. Set VITE_FIXTURE_MODE=true in frontend/.env.local to start with it on. */
export const FIXTURE_MODE_DEFAULT = import.meta.env.VITE_FIXTURE_MODE === 'true'

export const FIXTURE_FILE_NAME: string = slideSet.fileName
export const FIXTURE_BACKGROUND: string = slideSet.background
export const FIXTURE_SLIDES: Slide[] = slideSet.slides
export const FIXTURE_TRANSCRIPT: string = presentation.text
/** The fixture transcript's words in order. The Live coaching simulation "speaks" these, so its transcript reads like a talk. */
export const FIXTURE_TRANSCRIPT_WORDS: readonly string[] = presentation.text.split(/\s+/).filter(Boolean)
/** Fixed coaching comments by reason code. {slide} stands for the slide number. */
export const FIXTURE_COACH_REPLIES: Record<'pace_fast' | 'pace_slow' | 'slide_complete' | 'slide_check' | 'manual', { speak: boolean; comment: string }> = coachFeedback.replies
export const FIXTURE_QA_PERSONA = qa.persona as 'professor' | 'investor' | 'beginner' | 'interviewer'
export const FIXTURE_QA_TURNS: HistoryTurn[] = qa.turns.map((t) => ({
  role: t.role === 'agent' ? 'agent' : 'user',
  message: t.message,
  timeInCallSecs: t.timeInCallSecs,
  interrupted: 'interrupted' in t ? Boolean(t.interrupted) : false,
}))

/** A Scribe-shaped result built from the fixture. Word timestamps are evenly spaced and synthetic. */
export function fixtureTranscription(): TranscribeResult {
  const tokens = presentation.text.split(/\s+/).filter(Boolean)
  const step = presentation.durationSecs / tokens.length
  const words: ScribeWord[] = []
  tokens.forEach((text, i) => {
    const start = Number((i * step).toFixed(3))
    words.push({ text, type: 'word', start, end: Number((start + step * 0.8).toFixed(3)), logprob: null })
    if (i < tokens.length - 1) words.push({ text: ' ', type: 'spacing', start: null, end: null, logprob: null })
  })
  return {
    model: 'fixture (synthetic)',
    text: presentation.text,
    languageCode: presentation.languageCode,
    languageProbability: null,
    audioDurationSecs: presentation.durationSecs,
    upstreamMs: 0,
    upload: { mimeType: 'none (fixture)', bytes: 0 },
    fieldsReceived: { response: ['audio_duration_secs', 'language_code', 'text', 'words'], word: ['end', 'start', 'text', 'type'] },
    words,
  }
}

/** Replay speed for the fixture Q&A. 1 is real time (about 80 s). Set VITE_FIXTURE_SPEED=4 to run four times faster. */
export const FIXTURE_SPEED = Number(import.meta.env.VITE_FIXTURE_SPEED) > 0 ? Number(import.meta.env.VITE_FIXTURE_SPEED) : 1

/** A conversation-history-shaped result built from the fixture. `turnCount` limits it to the turns replayed so far. */
export function fixtureHistory(turnCount = FIXTURE_QA_TURNS.length): ConversationHistory {
  const turns = FIXTURE_QA_TURNS.slice(0, turnCount)
  return {
    status: 'done',
    ready: true,
    durationSecs: turns.length === FIXTURE_QA_TURNS.length ? qa.durationSecs : (turns.at(-1)?.timeInCallSecs ?? 0),
    terminationReason: 'fixture replay',
    error: null,
    overridesRecorded: { prompt: false, firstMessage: false },
    transcript: turns,
  }
}
