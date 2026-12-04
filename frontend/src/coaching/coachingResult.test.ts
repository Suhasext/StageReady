// Tests for turning a finished Live coaching session into a presentation result and the /api/evaluate field. No network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { TranscribeResult } from '../feasibility/api.ts'
import { buildCoachingPresentation, liveCoachingPayload, type BuildArgs } from './coachingResult.ts'
import type { CoachingLogEntry, CoachingSummary } from './coachingSession.ts'

/** A stand-in for Silent mode's buildResult with the same rule: words of type "word", pace = words / minutes. */
/** The same shape as Silent mode's PresentationResult, for the fields these tests read. */
interface Built {
  title: string
  transcript: string
  words: TranscribeResult['words']
  wordCount: number
  durationMs: number
  wordsPerMinute: number | null
  recording: null
  fixture: boolean
}

const build = (a: BuildArgs): Built => {
  const words = a.transcription.words.filter((w) => w.type === 'word').length
  return {
    title: a.title,
    transcript: a.transcription.text,
    words: a.transcription.words,
    wordCount: words,
    durationMs: a.durationMs,
    wordsPerMinute: a.durationMs > 0 ? Math.round(words / (a.durationMs / 60000)) : null,
    recording: a.recording,
    fixture: a.fixture,
  }
}

const fixture = (): TranscribeResult => ({
  model: 'fixture',
  text: 'Hello everyone today',
  languageCode: 'en',
  languageProbability: null,
  audioDurationSecs: 62,
  upstreamMs: 0,
  upload: { mimeType: 'none', bytes: 0 },
  fieldsReceived: { response: [], word: [] },
  words: [
    { text: 'Hello', type: 'word', start: 0, end: 1, logprob: null },
    { text: 'everyone', type: 'word', start: 1, end: 2, logprob: null },
    { text: 'today', type: 'word', start: 2, end: 3, logprob: null },
  ],
})

const entry = (over: Partial<CoachingLogEntry>): CoachingLogEntry => ({
  id: 1,
  slide: 1,
  reason: 'pace_fast',
  comment: 'On slide 1, slow down.',
  speak: true,
  source: 'fixture',
  error: null,
  voice: 'would speak',
  decidedAtMs: 12_000,
  atMs: 12_400,
  ...over,
})

const summary = (over: Partial<CoachingSummary> = {}): CoachingSummary => ({
  option: 'on_problem',
  comments: [entry({})],
  slides: [
    { slide: 1, words: 40, dwellMs: 12_632, wpm: 190 },
    { slide: 2, words: 0, dwellMs: 3_000, wpm: 0 },
  ],
  tokens: Array.from({ length: 40 }, (_, i) => `w${i}`),
  endedAtMs: 15_632,
  ...over,
})

describe('buildCoachingPresentation', () => {
  it('uses the simulated words in order and the simulated duration', () => {
    const { presentation, coaching } = buildCoachingPresentation({ title: 'Deck', summary: summary(), fixtureTranscription: fixture, build })
    assert.equal(coaching.transcriptSource, 'simulated words')
    assert.equal(presentation.transcript.split(' ')[0], 'w0')
    assert.equal(presentation.transcript.split(' ').length, 40)
    assert.equal(presentation.wordCount, 40)
    assert.equal(presentation.durationMs, 15_632)
    assert.equal(presentation.wordsPerMinute, Math.round(40 / (15_632 / 60000)))
    assert.equal(presentation.fixture, true)
    assert.equal(presentation.recording, null)
  })

  it('gives the synthetic word times inside the simulated duration', () => {
    const { presentation } = buildCoachingPresentation({ title: 'Deck', summary: summary(), fixtureTranscription: fixture, build })
    const words = presentation.words.filter((w) => w.type === 'word')
    assert.equal(words[0]?.start, 0)
    assert.ok((words.at(-1)?.end ?? 0) <= 15.632)
  })

  it('uses the fixture transcript and its duration when no words were added, and says so', () => {
    const { presentation, coaching } = buildCoachingPresentation({ title: 'Deck', summary: summary({ tokens: [], comments: [] }), fixtureTranscription: fixture, build })
    assert.equal(coaching.transcriptSource, 'fixture transcript')
    assert.equal(presentation.transcript, 'Hello everyone today')
    assert.equal(presentation.durationMs, 62_000)
  })

  it('keeps the coaching summary for the report', () => {
    const s = summary()
    const { coaching } = buildCoachingPresentation({ title: 'Deck', summary: s, fixtureTranscription: fixture, build })
    assert.equal(coaching.summary, s)
  })
})

describe('liveCoachingPayload', () => {
  it('sends slide, reason, comment, time, and per-slide words, seconds and pace', () => {
    const payload = liveCoachingPayload({ summary: summary(), transcriptSource: 'simulated words' })
    assert.deepEqual(payload, {
      option: 'on_problem',
      comments: [{ slide: 1, reason: 'pace_fast', comment: 'On slide 1, slow down.', atSecs: 12.4 }],
      slides: [
        { slide: 1, words: 40, dwellSecs: 12.632, wordsPerMinute: 190 },
        { slide: 2, words: 0, dwellSecs: 3, wordsPerMinute: 0 },
      ],
    })
  })

  it('sends an empty text for a silent or failed comment, never the error message', () => {
    const payload = liveCoachingPayload({
      summary: summary({
        comments: [entry({ speak: false, comment: '' }), entry({ id: 2, speak: false, comment: '', source: 'error', error: 'Gemini is temporarily unavailable.' })],
      }),
      transcriptSource: 'simulated words',
    })
    assert.deepEqual(
      payload.comments.map((c) => c.comment),
      ['', ''],
    )
  })
})
