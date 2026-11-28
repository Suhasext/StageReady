import type { ScribeWord } from './api'

// Single-token fillers only. "like" and "you know" are ambiguous, so they are not counted.
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'ah', 'hmm', 'mm', 'mhm'])
const PAUSE_SECS = 1.5

export interface ScribeAnalysis {
  wordCount: number
  typeCounts: Record<string, number>
  wordsHaveTimestamps: boolean
  fillerCount: number
  fillerExamples: string[]
  pausesOverThreshold: number
  pauseThresholdSecs: number
  averageLogprob: number | null
}

export function analyzeScribe(words: ScribeWord[]): ScribeAnalysis {
  const typeCounts: Record<string, number> = {}
  for (const w of words) typeCounts[w.type] = (typeCounts[w.type] ?? 0) + 1

  const spoken = words.filter((w) => w.type === 'word')
  const fillers = spoken.filter((w) => FILLERS.has(w.text.toLowerCase().replace(/[^a-z]/g, '')))
  const timed = spoken.filter((w) => w.start !== null && w.end !== null)

  let pauses = 0
  for (let i = 1; i < timed.length; i += 1) {
    const prev = timed[i - 1]
    const cur = timed[i]
    if (prev?.end != null && cur?.start != null && cur.start - prev.end >= PAUSE_SECS) pauses += 1
  }

  const logprobs = spoken.map((w) => w.logprob).filter((v): v is number => v !== null)
  return {
    wordCount: spoken.length,
    typeCounts,
    wordsHaveTimestamps: spoken.length > 0 && timed.length === spoken.length,
    fillerCount: fillers.length,
    fillerExamples: [...new Set(fillers.map((w) => w.text))].slice(0, 5),
    pausesOverThreshold: pauses,
    pauseThresholdSecs: PAUSE_SECS,
    averageLogprob: logprobs.length ? logprobs.reduce((a, b) => a + b, 0) / logprobs.length : null,
  }
}
