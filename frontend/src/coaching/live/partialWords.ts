// Pure helpers for turning Scribe Realtime partial transcripts into new words, for arrival-time slide assignment.
// A partial holds the whole current segment so far. Only the words beyond the most seen in this segment are new.
// A committed segment starts a new one. Partials carry no word times (step 3 live run), so arrival time is what we have.

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean)

export class PartialWordTracker {
  private seen = 0

  /** Returns the words in this partial that were not counted before. Empty if the partial is the same or shorter. */
  partial(text: string): string[] {
    const words = wordsOf(text)
    if (words.length <= this.seen) return []
    const fresh = words.slice(this.seen)
    this.seen = words.length
    return fresh
  }

  /**
   * A segment was committed. Words in the committed text that no partial ever showed are returned once, so the
   * last words of a segment are not lost when the commit arrives before a final partial. Then the count resets.
   */
  committed(text: string): string[] {
    const words = wordsOf(text)
    const fresh = words.length > this.seen ? words.slice(this.seen) : []
    this.seen = 0
    return fresh
  }

  reset() {
    this.seen = 0
  }
}

/** True while words may be the coach's own voice coming back through the microphone: during playback and a short tail after it. */
export function isEchoWindow(nowMs: number, speaking: boolean, lastSpeechEndMs: number | null, tailMs: number): boolean {
  if (speaking) return true
  return lastSpeechEndMs !== null && nowMs - lastSpeechEndMs < tailMs
}
