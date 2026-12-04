import { FEEDBACK_MAX_WORDS } from '../coachingConfig'
import type { VoiceOutcome } from '../coachingSession'
import { accessHeaders } from '../../shared/accessCode'

// Plays one coaching comment: POST /api/coach/speak (ElevenLabs text to speech on the backend) and an <audio> element.
// The MP3 is held as an object URL only while it plays. Uses credits, so it runs only after the guardrails say to coach.

export type SpeechEvent = { type: 'started' } | { type: 'ended' } | { type: 'failed'; error: string }

export class SpeechPlayer {
  private audio: HTMLAudioElement | null = null
  private finish: ((outcome: VoiceOutcome) => void) | null = null
  private url: string | null = null
  private readonly onEvent: (event: SpeechEvent) => void

  constructor(onEvent: (event: SpeechEvent) => void) {
    this.onEvent = onEvent
  }

  /** Resolves when the audio has finished ('spoken'), was stopped ('stopped'), or could not be made or played ('voice failed'). */
  speak(text: string): Promise<VoiceOutcome> {
    this.stop()
    return new Promise<VoiceOutcome>((resolve) => {
      this.finish = resolve
      void this.run(text)
    })
  }

  private async run(text: string) {
    try {
      const res = await fetch('/api/coach/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...accessHeaders() },
        body: JSON.stringify({ text, maxFeedbackWords: FEEDBACK_MAX_WORDS }),
      })
      if (!this.finish) return
      if (!res.ok) {
        // Every route answers errors as { error: { code, message } }. The message is the backend's readable text.
        let message = `HTTP ${res.status}`
        try {
          const body = (await res.json()) as { error?: { message?: string } }
          if (body.error?.message) message = body.error.message
        } catch {
          // keep the status line
        }
        this.fail(message)
        return
      }
      const blob = await res.blob()
      if (!this.finish) return
      this.url = URL.createObjectURL(blob)
      const audio = new Audio(this.url)
      this.audio = audio
      audio.addEventListener('playing', () => this.onEvent({ type: 'started' }), { once: true })
      audio.addEventListener('ended', () => this.done('spoken'), { once: true })
      audio.addEventListener('error', () => this.fail('The audio could not be played.'), { once: true })
      await audio.play()
    } catch (err) {
      this.fail(err instanceof Error ? err.message : 'The coach audio could not be played.')
    }
  }

  private fail(error: string) {
    this.onEvent({ type: 'failed', error })
    this.done('voice failed')
  }

  private done(outcome: VoiceOutcome) {
    const finish = this.finish
    this.finish = null
    this.audio?.pause()
    this.audio = null
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
    if (finish) {
      if (outcome !== 'voice failed') this.onEvent({ type: 'ended' })
      finish(outcome)
    }
  }

  /** Stops any audio at once. A speak() in progress resolves with 'stopped'. */
  stop() {
    if (this.finish) this.done('stopped')
  }
}
