import type { ScribeWord, TranscribeResult } from '../feasibility/api'
import { stripDeliveryTags } from '../feasibility/deliveryTags'

/** FR-04 safety cap. It does not replace End Presentation. */
export const RECORDING_CAP_MS = 20 * 60 * 1000
/** The warning appears this long before the cap. */
export const CAP_WARNING_MS = 2 * 60 * 1000

/** Everything Milestone 5 and later need from the presentation. Held in React state only. */
export interface PresentationResult {
  title: string
  /** Transcript with bracketed delivery tags removed. This is what is shown and passed on. */
  transcript: string
  /** Transcript exactly as Scribe (or the fixture) returned it. */
  rawTranscript: string
  words: ScribeWord[]
  wordCount: number
  durationMs: number
  /** Word count divided by the recorded duration in minutes. Null when the duration is zero. */
  wordsPerMinute: number | null
  recording: { mimeType: string; bytes: number; tracksReleased: boolean } | null
  /** True when the transcript came from the synthetic fixtures, not from Scribe. */
  fixture: boolean
}

export function presentationTitle(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '') || fileName
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function buildResult(args: {
  title: string
  transcription: TranscribeResult
  durationMs: number
  recording: PresentationResult['recording']
  fixture: boolean
}): PresentationResult {
  const { transcription, durationMs } = args
  const transcript = stripDeliveryTags(transcription.text)
  const spoken = transcription.words.filter((w) => w.type === 'word')
  // Scribe returns typed words. Fall back to splitting the text if the word list is missing.
  const wordCount = spoken.length > 0 ? spoken.length : transcript.split(/\s+/).filter(Boolean).length
  const minutes = durationMs / 60000
  return {
    title: args.title,
    transcript,
    rawTranscript: transcription.text,
    words: transcription.words,
    wordCount,
    durationMs,
    wordsPerMinute: minutes > 0 ? Math.round(wordCount / minutes) : null,
    recording: args.recording,
    fixture: args.fixture,
  }
}
