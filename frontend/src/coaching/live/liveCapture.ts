import { LIVE_CHUNK_MS, LIVE_SAMPLE_RATE } from '../coachingConfig'
import workletUrl from './pcm-worklet.js?url'

const MS_PER_SECOND = 1000

/** Why the microphone or the audio tap could not start. The message is kept for the /coach-lab page; Live coaching shows its own text by code. */
export type LiveCaptureErrorCode = 'mic_denied' | 'mic_missing' | 'mic_failed' | 'audio_rate' | 'audio_failed'

export class LiveCaptureError extends Error {
  readonly code: LiveCaptureErrorCode
  constructor(code: LiveCaptureErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export interface Chunk {
  /** 16-bit mono PCM at LIVE_SAMPLE_RATE. */
  pcm: Int16Array
  /** Loudness of the chunk, 0 to 1. */
  rms: number
}

/**
 * One microphone stream, opened once, with a Web Audio tap that turns it into PCM chunks.
 * The same stream can also feed a MediaRecorder, so there is a single getUserMedia call.
 * The audio clock counts samples, not wall time: `clockMs()` is how much audio has been captured since `arm()`.
 */
export interface LiveCapture {
  stream: MediaStream
  contextRate: number
  /** Start delivering chunks. The audio clock starts at 0 here. */
  arm: (onChunk: (chunk: Chunk) => void) => void
  disarm: () => void
  clockMs: () => number
  /** Releases the Web Audio graph. It does not stop the stream's tracks. The caller stops them after the recorder is done. */
  close: () => Promise<void>
}

export async function openLiveCapture(options: { echoCancellation: boolean }): Promise<LiveCapture> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: options.echoCancellation, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
  } catch (err) {
    const name = err instanceof DOMException ? err.name : ''
    if (name === 'NotAllowedError') throw new LiveCaptureError('mic_denied', 'Microphone permission was denied. Allow it in the address bar and try again.')
    if (name === 'NotFoundError') throw new LiveCaptureError('mic_missing', 'No microphone was found.')
    throw new LiveCaptureError('mic_failed', 'Could not open the microphone.')
  }

  const context = new AudioContext({ sampleRate: LIVE_SAMPLE_RATE })
  try {
    if (context.sampleRate !== LIVE_SAMPLE_RATE) {
      throw new LiveCaptureError('audio_rate', `The browser ran the audio at ${context.sampleRate} Hz instead of ${LIVE_SAMPLE_RATE} Hz. Live transcription stops here and does not resample.`)
    }
    await context.audioWorklet.addModule(workletUrl)
    const chunkSamples = Math.round((LIVE_SAMPLE_RATE * LIVE_CHUNK_MS) / MS_PER_SECOND)
    const node = new AudioWorkletNode(context, 'pcm-capture', { processorOptions: { chunkSamples } })
    const source = context.createMediaStreamSource(stream)
    // The node's output goes to a silent gain so the browser keeps pulling audio through it, without playing the microphone.
    const mute = context.createGain()
    mute.gain.value = 0
    source.connect(node)
    node.connect(mute)
    mute.connect(context.destination)

    let processed = 0
    let origin = 0
    let handler: ((chunk: Chunk) => void) | null = null
    node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
      const pcm = new Int16Array(e.data.pcm)
      processed += pcm.length
      handler?.({ pcm, rms: e.data.rms })
    }

    return {
      stream,
      contextRate: context.sampleRate,
      arm: (onChunk) => {
        origin = processed
        handler = onChunk
      },
      disarm: () => {
        handler = null
      },
      clockMs: () => ((processed - origin) / LIVE_SAMPLE_RATE) * MS_PER_SECOND,
      close: async () => {
        handler = null
        node.port.onmessage = null
        source.disconnect()
        node.disconnect()
        mute.disconnect()
        if (context.state !== 'closed') await context.close()
      },
    }
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop())
    if (context.state !== 'closed') await context.close()
    throw err instanceof LiveCaptureError ? err : new LiveCaptureError('audio_failed', 'Could not start audio capture.')
  }
}

/** Base64 of the PCM bytes, the form the Scribe Realtime `send` call takes. */
export function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0)
  return btoa(binary)
}
