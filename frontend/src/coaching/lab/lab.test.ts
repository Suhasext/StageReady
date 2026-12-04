// Tests for the pure helpers used by the Live coaching spike page. No network, no microphone.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { summarizeDelays } from './delayStats.ts'
import { computePaceTable, type SlideChange, type TimedWord } from './paceCompare.ts'
import { slideAt, summarizeAssignment, type CountEvent } from './slideAssignment.ts'
import { alignWords, normalizeWords } from './transcriptDiff.ts'

describe('normalizeWords', () => {
  it('lower-cases, removes punctuation and bracketed audio events, keeps apostrophes and numbers', () => {
    assert.deepEqual(normalizeWords("Hello, World! It's 5% (laughter) [pause] done."), ['hello', 'world', "it's", '5', 'done'])
  })
  it('returns an empty list for empty or punctuation-only text', () => {
    assert.deepEqual(normalizeWords(''), [])
    assert.deepEqual(normalizeWords(' ... !! '), [])
  })
})

describe('alignWords', () => {
  const w = (s: string) => s.split(' ').filter(Boolean)

  it('identical lists match with zero error', () => {
    const a = alignWords(w('a b c'), w('a b c'))
    assert.equal(a.matches, 3)
    assert.equal(a.wer, 0)
  })

  it('counts a substitution, a deletion and an insertion', () => {
    const sub = alignWords(w('a b c'), w('a x c'))
    assert.deepEqual([sub.substitutions, sub.deletions, sub.insertions], [1, 0, 0])
    const del = alignWords(w('a b c'), w('a c'))
    assert.deepEqual([del.substitutions, del.deletions, del.insertions], [0, 1, 0])
    const ins = alignWords(w('a c'), w('a b c'))
    assert.deepEqual([ins.substitutions, ins.deletions, ins.insertions], [0, 0, 1])
  })

  it('computes the word error rate against the reference', () => {
    const a = alignWords(w('one two three four'), w('one too three'))
    assert.equal(a.substitutions + a.deletions + a.insertions, 2)
    assert.equal(a.wer, 0.5)
  })

  it('handles an empty reference or an empty hypothesis', () => {
    assert.equal(alignWords([], w('a b')).wer, null)
    assert.equal(alignWords([], w('a b')).insertions, 2)
    const none = alignWords(w('a b'), [])
    assert.equal(none.deletions, 2)
    assert.equal(none.wer, 1)
  })

  it('keeps every word exactly once in the alignment', () => {
    const ref = w('the quick brown fox jumps over the lazy dog')
    const hyp = w('the quick brown box jumps over a lazy dog today')
    const a = alignWords(ref, hyp)
    assert.equal(a.ops.filter((o) => o.kind !== 'ins').length, ref.length)
    assert.equal(a.ops.filter((o) => o.kind !== 'del').length, hyp.length)
  })
})

describe('summarizeDelays', () => {
  it('returns null for an empty list', () => {
    assert.equal(summarizeDelays([]), null)
  })
  it('gives median, 90th percentile and worst', () => {
    const s = summarizeDelays([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000])
    assert.deepEqual(s, { count: 10, medianMs: 500, p90Ms: 900, maxMs: 1000 })
  })
  it('ignores values that are not finite', () => {
    assert.equal(summarizeDelays([Number.NaN, 250])?.count, 1)
  })
})

describe('computePaceTable', () => {
  const words = (count: number, startSec: number, perWordSec: number): TimedWord[] =>
    Array.from({ length: count }, (_, i) => ({ text: `w${i}`, startSec: startSec + i * perWordSec, endSec: startSec + i * perWordSec + perWordSec * 0.8 }))

  it('shows both pace definitions: time on the slide and first word to last word', () => {
    // Slide 1 for 30 s. The presenter is silent for 10 s, then says 40 words over 20 s (one word per 0.5 s).
    const changes: SlideChange[] = [
      { slide: 1, atMs: 0 },
      { slide: 2, atMs: 30_000 },
    ]
    const rows = computePaceTable(changes, words(40, 10, 0.5), 30_000)
    const row = rows.find((r) => r.slide === 1)
    assert.ok(row)
    assert.equal(row.words, 40)
    assert.equal(row.dwellMs, 30_000)
    assert.equal(row.wpmOnSlide, 80) // 40 words in 30 s
    // First word starts at 10 s, the last ends at 10 + 39 * 0.5 + 0.4 = 29.9 s.
    assert.equal(Math.round(row.speakingMs), 19_900)
    assert.equal(Math.round(row.wpmSpeaking ?? 0), 121)
  })

  it('assigns words to slides by their own timestamps and sums repeated visits', () => {
    const changes: SlideChange[] = [
      { slide: 1, atMs: 0 },
      { slide: 2, atMs: 10_000 },
      { slide: 1, atMs: 20_000 },
      { slide: 3, atMs: 30_000 },
    ]
    const all = [...words(10, 1, 0.5), ...words(5, 12, 0.5), ...words(10, 21, 0.5)]
    const rows = computePaceTable(changes, all, 40_000)
    assert.deepEqual(
      rows.map((r) => [r.slide, r.words, r.visits]),
      [
        [1, 20, 2],
        [2, 5, 1],
        [3, 0, 1],
      ],
    )
    assert.equal(rows[0]?.dwellMs, 20_000)
  })

  it('gives no speaking pace for fewer than two words, and ignores words before the first slide', () => {
    const rows = computePaceTable([{ slide: 1, atMs: 5_000 }], [...words(1, 1, 0.5), ...words(1, 6, 0.5)], 10_000)
    assert.equal(rows[0]?.words, 1)
    assert.equal(rows[0]?.wpmSpeaking, null)
  })
})

describe('slideAt', () => {
  const changes: SlideChange[] = [
    { slide: 1, atMs: 0 },
    { slide: 2, atMs: 10_000 },
  ]
  it('returns the slide showing at a time, switching exactly at the change', () => {
    assert.equal(slideAt(changes, 9_999), 1)
    assert.equal(slideAt(changes, 10_000), 2)
  })
  it('returns null before the first change and for no changes', () => {
    assert.equal(slideAt([{ slide: 1, atMs: 500 }], 100), null)
    assert.equal(slideAt([], 100), null)
  })
})

describe('summarizeAssignment', () => {
  const changes: SlideChange[] = [
    { slide: 1, atMs: 0 },
    { slide: 2, atMs: 10_000 },
    { slide: 3, atMs: 20_000 },
  ]
  const ev = (atMs: number, slide: number, delta: number): CountEvent => ({ atMs, slide, delta })

  it('separates what was known at the change from what arrived later, and when it settled', () => {
    const events = [ev(4_000, 1, 10), ev(12_000, 1, 5), ev(14_500, 1, 3), ev(15_000, 2, 20), ev(31_000, 2, 4)]
    const rows = summarizeAssignment(events, changes, 30_000, false)
    assert.deepEqual(rows[0], { slide: 1, final: 18, atChange: 10, settleMs: 4_500 })
    // Slide 2 was left at 20 s, and its last count change came at 31 s, which is after the run ended but still counted.
    assert.deepEqual(rows[1], { slide: 2, final: 24, atChange: 20, settleMs: 11_000 })
  })

  it('a slide whose count was complete at the change settles at zero', () => {
    const rows = summarizeAssignment([ev(3_000, 1, 12)], changes, 30_000, false)
    assert.deepEqual(rows[0], { slide: 1, final: 12, atChange: 12, settleMs: 0 })
  })

  it('counts an event at the exact moment of leaving as known at the change', () => {
    const rows = summarizeAssignment([ev(10_000, 1, 7)], changes, 30_000, false)
    assert.equal(rows[0]?.atChange, 7)
    assert.equal(rows[0]?.settleMs, 0)
  })

  it('while live, the open slide has no leave time yet', () => {
    const rows = summarizeAssignment([ev(25_000, 3, 4)], changes, 26_000, true)
    assert.deepEqual(rows[2], { slide: 3, final: 4, atChange: null, settleMs: null })
  })

  it('a revisited slide uses its last leave time and sums all its words', () => {
    const revisit: SlideChange[] = [
      { slide: 1, atMs: 0 },
      { slide: 2, atMs: 5_000 },
      { slide: 1, atMs: 10_000 },
      { slide: 2, atMs: 20_000 },
    ]
    const rows = summarizeAssignment([ev(4_000, 1, 5), ev(18_000, 1, 6)], revisit, 30_000, false)
    assert.deepEqual(rows[0], { slide: 1, final: 11, atChange: 11, settleMs: 0 })
  })

  it('returns no rows without slide changes', () => {
    assert.deepEqual(summarizeAssignment([ev(1, 1, 1)], [], 1_000, false), [])
  })
})
