// SYNTHETIC fixtures from /fixtures. Fixture mode replays these instead of calling ElevenLabs.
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

/** A conversation-history-shaped result built from the fixture. */
export function fixtureHistory(): ConversationHistory {
  return {
    status: 'done',
    durationSecs: qa.durationSecs,
    terminationReason: 'fixture replay',
    overridesRecorded: { prompt: false, firstMessage: false },
    transcript: FIXTURE_QA_TURNS,
  }
}
