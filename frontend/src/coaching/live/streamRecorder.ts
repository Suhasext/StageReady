// A MediaRecorder on an existing stream, so the recording and the live transcript share one getUserMedia call.
// Shared by Live coaching and the /coach-lab spike. The audio stays in memory as a Blob.

import { RECORDER_AUDIO_BITS_PER_SECOND } from '../../shared/uploadSize'

const RECORDER_MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
const SLICE_MS = 1000

export interface StreamRecording {
  blob: Blob
  mimeType: string
  bytes: number
  durationMs: number
}

export interface StreamRecorder {
  /** Stops the recorder and resolves with everything recorded so far. Safe to call twice. */
  stop: () => Promise<StreamRecording>
  /** Called once if the recorder fails on its own. What was recorded so far is still returned by stop(). */
  onFailure: (handler: () => void) => void
}

export function startStreamRecorder(stream: MediaStream): StreamRecorder {
  if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder is not supported in this browser.')
  const mimeType = RECORDER_MIME.find((m) => MediaRecorder.isTypeSupported(m))
  // The same low bitrate as Silent mode, so the recording fits the 4.5 MB request limit of the Vercel demo (see uploadSize.ts).
  const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: RECORDER_AUDIO_BITS_PER_SECOND })
  const chunks: Blob[] = []
  const startedAt = performance.now()
  let failure: (() => void) | null = null
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }
  recorder.onerror = () => failure?.()
  recorder.start(SLICE_MS)

  let stopping: Promise<StreamRecording> | null = null
  const stop = () => {
    stopping ??= new Promise<StreamRecording>((resolve) => {
      const finish = () => {
        const type = recorder.mimeType || chunks[0]?.type || 'unknown'
        const blob = new Blob(chunks, { type })
        resolve({ blob, mimeType: type, bytes: blob.size, durationMs: performance.now() - startedAt })
      }
      if (recorder.state === 'inactive') finish()
      else {
        recorder.addEventListener('stop', finish, { once: true })
        recorder.stop()
      }
    })
    return stopping
  }
  return { stop, onFailure: (handler) => (failure = handler) }
}
