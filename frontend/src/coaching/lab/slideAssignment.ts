// Compares ways of assigning spoken words to slides while the presenter is still talking (Live coaching spike, step 3b).
// Pure code. Every time is in milliseconds on the audio clock (captured audio since the live session started).

import type { SlideChange } from './paceCompare.ts'

/** `delta` words were assigned to `slide`, and the assignment became known at `atMs`. */
export interface CountEvent {
  atMs: number
  slide: number
  delta: number
}

export interface AssignmentRow {
  slide: number
  /** Words assigned to the slide by the end of the run. */
  final: number
  /** Words already assigned at the moment the presenter left the slide. Null while the slide is still showing. */
  atChange: number | null
  /** How long after leaving the slide its count last changed. Zero means it was complete at the moment of the change. Null while the slide is still showing. */
  settleMs: number | null
}

/** The slide showing at `timeMs`: the last change at or before it. Null before the first change. */
export function slideAt(changes: readonly SlideChange[], timeMs: number): number | null {
  let found: number | null = null
  for (const c of changes) {
    if (c.atMs <= timeMs) found = c.slide
  }
  return found
}

/**
 * One row per slide shown. The leave time of a slide is when the presenter left it for the last time.
 * `live` says whether the last visit is still open, so its row has no leave time yet.
 */
export function summarizeAssignment(events: readonly CountEvent[], changes: readonly SlideChange[], endMs: number, live: boolean): AssignmentRow[] {
  const leave = new Map<number, number | null>()
  changes.forEach((c, i) => {
    const next = changes[i + 1]
    leave.set(c.slide, next ? next.atMs : live ? null : endMs)
  })
  return [...leave.keys()]
    .sort((a, b) => a - b)
    .map((slide) => {
      const mine = events.filter((e) => e.slide === slide)
      const final = mine.reduce((n, e) => n + e.delta, 0)
      const leftAt = leave.get(slide) ?? null
      if (leftAt === null) return { slide, final, atChange: null, settleMs: null }
      const atChange = mine.filter((e) => e.atMs <= leftAt).reduce((n, e) => n + e.delta, 0)
      const later = mine.filter((e) => e.atMs > leftAt && e.delta !== 0).map((e) => e.atMs)
      return { slide, final, atChange, settleMs: later.length ? Math.max(...later) - leftAt : 0 }
    })
}
