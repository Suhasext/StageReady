// Recording size rules for the Vercel demo. Pure code, no imports, so it is unit tested.
//
// Vercel Functions reject a request body over 4.5 MB with 413 FUNCTION_PAYLOAD_TOO_LARGE
// (https://vercel.com/docs/functions/limitations). Chrome's default recorder bitrate is about 128 kbps, which is roughly
// 19 MB for 20 minutes, so the recorders ask for a much lower bitrate (RECORDER_AUDIO_BITS_PER_SECOND).
//
// Measured with Chrome's fake microphone, 60 s per run, no network (README, "Vercel deployment plan"): the default is 121 to 129 kbps,
// and at 24 kbps the recording came out at 20.8 to 24.6 kbps, which is 3.1 to 3.7 MB for 20 minutes. Those inputs were test signals,
// not human speech, and Scribe's accuracy at this bitrate has NOT been verified.

/** Target audio bitrate for both recorders (Silent mode and Live coaching). One value, so the two cannot drift apart. */
export const RECORDER_AUDIO_BITS_PER_SECOND = 24_000

/** Most the request body may be. Vercel's limit is 4.5 MB; the 100 kB gap covers headers, uncertainty about MB versus MiB and encoder overshoot. */
export const UPLOAD_LIMIT_BYTES = 4_400_000

/** The multipart wrapper around the audio. Measured at 199 bytes; 1 kB is a safe allowance. */
export const MULTIPART_OVERHEAD_BYTES = 1_024

/** A warning starts at this share of the limit. At 24 kbps a 20-minute talk is about 84 percent, so the warning only appears if the encoder runs well above its target. */
export const UPLOAD_WARN_FRACTION = 0.9

export const UPLOAD_WARN_BYTES = Math.floor(UPLOAD_LIMIT_BYTES * UPLOAD_WARN_FRACTION)

export type UploadSizeLevel = 'ok' | 'near_limit' | 'too_large'

export interface UploadSizeCheck {
  level: UploadSizeLevel
  /** Bytes the request would carry: the audio plus the multipart wrapper. */
  requestBytes: number
  /** A readable message for 'near_limit' and 'too_large'. Empty when ok. */
  message: string
}

export const formatMegabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`

/** Checks a recording (in bytes) against the upload limit, before anything is sent. */
export function checkUploadSize(audioBytes: number): UploadSizeCheck {
  const requestBytes = audioBytes + MULTIPART_OVERHEAD_BYTES
  if (requestBytes > UPLOAD_LIMIT_BYTES) {
    return {
      level: 'too_large',
      requestBytes,
      message: `This recording is ${formatMegabytes(requestBytes)}, over the ${formatMegabytes(UPLOAD_LIMIT_BYTES)} the demo can upload, so it cannot be sent for transcription. It is still held in this tab, but it cannot be uploaded. Record a shorter presentation.`,
    }
  }
  if (audioBytes >= UPLOAD_WARN_BYTES) {
    return {
      level: 'near_limit',
      requestBytes,
      message: `The recording is ${formatMegabytes(audioBytes)} of the ${formatMegabytes(UPLOAD_LIMIT_BYTES)} the demo can upload. Finish up soon and click End Presentation. A longer recording cannot be sent for transcription.`,
    }
  }
  return { level: 'ok', requestBytes, message: '' }
}
