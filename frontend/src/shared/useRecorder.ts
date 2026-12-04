import { useCallback, useEffect, useRef, useState } from 'react'
import { RECORDER_AUDIO_BITS_PER_SECOND } from './uploadSize'

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

export interface RecordingResult {
  blob: Blob
  url: string
  mimeType: string
  bytes: number
  durationMs: number
  tracksBefore: number
  tracksEndedAfterStop: boolean
}

export type RecorderState = 'idle' | 'recording' | 'stopped'

export function supportedMimeTypes(): Record<string, boolean> {
  if (typeof MediaRecorder === 'undefined') return {}
  return Object.fromEntries(MIME_CANDIDATES.map((m) => [m, MediaRecorder.isTypeSupported(m)]))
}

export function useRecorder() {
  const [state, setState] = useState<RecorderState>('idle')
  const [elapsedMs, setElapsedMs] = useState(0)
  /** Set when the microphone or recorder fails mid-recording. What was recorded so far is kept. */
  const [failure, setFailure] = useState<string | null>(null)
  // Bytes recorded so far, for the upload size warning.
  const [bytes, setBytes] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedAtRef = useRef(0)

  useEffect(() => {
    if (state !== 'recording') return
    const id = window.setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 250)
    return () => window.clearInterval(id)
  }, [state])

  // If the page is left while recording (for example the user confirms leaving the stage), release the microphone.
  useEffect(
    () => () => {
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null
        recorder.onerror = null
        try {
          recorder.stop()
        } catch {
          // Already stopped.
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  const start = useCallback(async () => {
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder is not supported in this browser.')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ''
      if (name === 'NotAllowedError') throw new Error('Microphone permission was denied. Allow it in the browser address bar and try again.')
      if (name === 'NotFoundError') throw new Error('No microphone was found.')
      throw new Error('Could not open the microphone.')
    }
    const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m))
    // A low bitrate keeps a 20-minute talk under the 4.5 MB request limit of the Vercel demo (see uploadSize.ts).
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: RECORDER_AUDIO_BITS_PER_SECOND })
    chunksRef.current = []
    setBytes(0)
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        chunksRef.current.push(e.data)
        setBytes((b) => b + e.data.size)
      }
    }
    // track.stop() in stop() does not fire 'ended', so this only fires when the device goes away on its own.
    const onLost = (reason: string) => {
      if (recorderRef.current === recorder) setFailure(reason)
    }
    recorder.onerror = () => onLost('The recorder stopped with an error.')
    stream.getAudioTracks().forEach((t) =>
      t.addEventListener('ended', () => onLost('The microphone stopped sending audio. It may have been unplugged or taken by another app.')),
    )
    setFailure(null)
    recorder.start(1000)
    recorderRef.current = recorder
    streamRef.current = stream
    startedAtRef.current = Date.now()
    setElapsedMs(0)
    setState('recording')
  }, [])

  /** Stops the recorder, then stops every track so the microphone is fully released. */
  const stop = useCallback(async (): Promise<RecordingResult> => {
    const recorder = recorderRef.current
    const stream = streamRef.current
    if (!recorder || !stream) throw new Error('Not recording.')
    const durationMs = Date.now() - startedAtRef.current
    await new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true })
      if (recorder.state !== 'inactive') recorder.stop()
      else resolve()
    })
    const tracks = stream.getTracks()
    tracks.forEach((t) => t.stop())
    const tracksEndedAfterStop = tracks.every((t) => t.readyState === 'ended')
    const mimeType = recorder.mimeType || chunksRef.current[0]?.type || 'unknown'
    const blob = new Blob(chunksRef.current, { type: mimeType })
    recorderRef.current = null
    streamRef.current = null
    setState('stopped')
    return {
      blob,
      url: URL.createObjectURL(blob),
      mimeType,
      bytes: blob.size,
      durationMs,
      tracksBefore: tracks.length,
      tracksEndedAfterStop,
    }
  }, [])

  /** Reads the live recorder, not React state, so it is correct inside a handler that just called stop(). */
  const isRecording = useCallback(() => recorderRef.current?.state === 'recording', [])

  return { state, elapsedMs, failure, bytes, start, stop, isRecording }
}
