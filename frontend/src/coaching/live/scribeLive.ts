import { AudioFormat, CommitStrategy, RealtimeEvents, Scribe, type RealtimeConnection } from '@elevenlabs/react'
import { request } from '../../feasibility/api'
import { LIVE_SAMPLE_RATE, LIVE_VAD_SILENCE_SECONDS } from '../coachingConfig'
import type { LiveCapture } from './liveCapture'

// Scribe Realtime pieces shared by Live coaching and the /coach-lab spike. Only documented SDK calls are used:
// Scribe.connect with manual audio options, connection.on, send({ audioBase64 }), commit() and close()
// (installed @elevenlabs/client 1.38.0, scribe/scribe.d.ts and scribe/connection.d.ts).

export interface ScribeToken {
  token: string
  modelId: string
  maxSessionSeconds: number
}

/**
 * Asks the backend for a single-use Scribe Realtime token whose session ElevenLabs closes after `maxSessionSeconds`.
 * The API key never leaves the backend. Opening the session with the token uses credits, so call this only from a click.
 */
export const requestScribeToken = (maxSessionSeconds: number) =>
  request<ScribeToken>('/api/coach/scribe-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ maxSessionSeconds }),
  })

/** Opens Scribe Realtime in manual audio mode: the app sends 16 kHz PCM from its own microphone stream. VAD commits segments. */
export function connectScribe(token: ScribeToken, options: { includeTimestamps: boolean }): RealtimeConnection {
  return Scribe.connect({
    token: token.token,
    modelId: token.modelId,
    includeTimestamps: options.includeTimestamps,
    audioFormat: AudioFormat.PCM_16000,
    sampleRate: LIVE_SAMPLE_RATE,
    commitStrategy: CommitStrategy.VAD,
    vadSilenceThresholdSecs: LIVE_VAD_SILENCE_SECONDS,
  })
}

/** Every error event in the installed RealtimeEvents enum. Each carries { message_type, error }. */
export const SCRIBE_ERROR_EVENTS: readonly RealtimeEvents[] = [
  RealtimeEvents.ERROR,
  RealtimeEvents.AUTH_ERROR,
  RealtimeEvents.QUOTA_EXCEEDED,
  RealtimeEvents.COMMIT_THROTTLED,
  RealtimeEvents.TRANSCRIBER_ERROR,
  RealtimeEvents.UNACCEPTED_TERMS,
  RealtimeEvents.RATE_LIMITED,
  RealtimeEvents.INPUT_ERROR,
  RealtimeEvents.INVALID_REQUEST,
  RealtimeEvents.QUEUE_OVERFLOW,
  RealtimeEvents.RESOURCE_EXHAUSTED,
  RealtimeEvents.SESSION_TIME_LIMIT_EXCEEDED,
  RealtimeEvents.CHUNK_SIZE_EXCEEDED,
  RealtimeEvents.INSUFFICIENT_AUDIO_ACTIVITY,
]

/** Errors that do not mean the session is broken: a throttled or empty commit. */
export const NON_FATAL_SCRIBE_EVENTS: readonly RealtimeEvents[] = [RealtimeEvents.COMMIT_THROTTLED, RealtimeEvents.INSUFFICIENT_AUDIO_ACTIVITY]

/** Listens to every error event with one handler. The cast is needed because each event has its own payload type. */
export function onScribeErrors(connection: RealtimeConnection, handler: (event: RealtimeEvents, error: string) => void) {
  const on = (connection as unknown as { on: (e: RealtimeEvents, l: (d: unknown) => void) => void }).on.bind(connection)
  for (const event of SCRIBE_ERROR_EVENTS) {
    on(event, (d) => handler(event, typeof (d as { error?: unknown })?.error === 'string' ? (d as { error: string }).error : 'no details'))
  }
}

/** Calls commit() so the last words are sent as a segment, then waits until `committed()` is true or `waitMs` passes. */
export async function commitAndWait(connection: RealtimeConnection, committed: () => boolean, waitMs: number): Promise<{ commitError: string | null; committed: boolean }> {
  let commitError: string | null = null
  try {
    connection.commit()
  } catch (err) {
    commitError = err instanceof Error ? err.message : 'commit failed'
  }
  const started = performance.now()
  while (!commitError && !committed() && performance.now() - started < waitMs) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return { commitError, committed: committed() }
}

/** Closes the connection and the audio tap, then stops every microphone track. Returns true if every track ended. */
export async function releaseLive(connection: RealtimeConnection | null, capture: LiveCapture | null): Promise<boolean | null> {
  try {
    connection?.close()
  } catch {
    // already closed
  }
  if (!capture) return null
  await capture.close()
  const tracks = capture.stream.getTracks()
  tracks.forEach((t) => t.stop())
  return tracks.every((t) => t.readyState === 'ended')
}
