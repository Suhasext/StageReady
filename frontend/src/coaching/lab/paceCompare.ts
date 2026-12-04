// Per-slide words and pace from timed words, with the two pace definitions side by side (Live coaching spike).
// Definition 1 is the one in PRD FR-11: words divided by time on the slide. It uses the real guardrail tracker.
// Definition 2 divides by the time from the first word to the last word on the slide. It is shown only for comparison.

import { applyEvent, createTracker, slideStats } from '../coachingGuardrails.ts'

const MS_PER_MINUTE = 60_000

export interface TimedWord {
  text: string
  /** Seconds from the start of the audio sent to the live transcription. */
  startSec: number
  endSec: number
}

/** The presenter moved to `slide` at `atMs` on the same audio clock as the words. */
export interface SlideChange {
  slide: number
  atMs: number
}

export interface PaceRow {
  slide: number
  visits: number
  words: number
  /** Time on the slide. */
  dwellMs: number
  /** Definition 1: words per minute over the time on the slide. */
  wpmOnSlide: number | null
  /** Time from the first word to the last word, summed over visits. */
  speakingMs: number
  /** Definition 2: words per minute over the speaking span. Null with fewer than 2 words. */
  wpmSpeaking: number | null
}

export function computePaceTable(changes: readonly SlideChange[], words: readonly TimedWord[], nowMs: number): PaceRow[] {
  let tracker = createTracker()
  for (const c of changes) tracker = applyEvent(tracker, { type: 'slide_changed', slide: c.slide, atMs: c.atMs })
  for (const w of words) tracker = applyEvent(tracker, { type: 'words', count: 1, atMs: w.startSec * 1000 })

  const slides = [...new Set(tracker.visits.map((v) => v.slide))].sort((a, b) => a - b)
  return slides.map((slide) => {
    const stats = slideStats(tracker, slide, nowMs)
    let speakingMs = 0
    for (const v of tracker.visits) {
      if (v.slide !== slide) continue
      const end = v.leaveMs ?? Number.POSITIVE_INFINITY
      const inside = words.filter((w) => w.startSec * 1000 >= v.enterMs && w.startSec * 1000 < end)
      if (inside.length === 0) continue
      const first = Math.min(...inside.map((w) => w.startSec))
      const last = Math.max(...inside.map((w) => w.endSec))
      speakingMs += Math.max(0, (last - first) * 1000)
    }
    return {
      slide,
      visits: stats.visits,
      words: stats.words,
      dwellMs: stats.dwellMs,
      wpmOnSlide: stats.wpm,
      speakingMs,
      wpmSpeaking: stats.words >= 2 && speakingMs > 0 ? (stats.words * MS_PER_MINUTE) / speakingMs : null,
    }
  })
}
