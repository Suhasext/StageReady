// Tests for the recording size rules. No browser and no network.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  MULTIPART_OVERHEAD_BYTES,
  RECORDER_AUDIO_BITS_PER_SECOND,
  UPLOAD_LIMIT_BYTES,
  UPLOAD_WARN_BYTES,
  checkUploadSize,
} from './uploadSize.ts'

/** Vercel's documented request body limit. */
const VERCEL_LIMIT_BYTES = 4_500_000

describe('upload size constants', () => {
  it('keep the limit below Vercel\'s 4.5 MB with a margin', () => {
    assert.ok(UPLOAD_LIMIT_BYTES < VERCEL_LIMIT_BYTES)
    assert.ok(VERCEL_LIMIT_BYTES - UPLOAD_LIMIT_BYTES >= 50_000)
  })

  it('leave a 20-minute recording at the target bitrate under the limit, even if the encoder overshoots by 10 percent', () => {
    const twentyMinutes = (RECORDER_AUDIO_BITS_PER_SECOND / 8) * 20 * 60
    assert.ok(twentyMinutes * 1.1 + MULTIPART_OVERHEAD_BYTES < UPLOAD_LIMIT_BYTES, `${twentyMinutes} bytes`)
  })

  it('cover the worst size measured with the fake microphone (184,590 bytes per minute at 24 kbps) for 20 minutes', () => {
    const measuredWorst20Minutes = 184_590 * 20
    assert.equal(checkUploadSize(measuredWorst20Minutes).level, 'ok')
  })

  it('would not cover the old default of about 128 kbps, which is why the bitrate is set', () => {
    const defaultTwentyMinutes = (128_000 / 8) * 20 * 60
    assert.equal(checkUploadSize(defaultTwentyMinutes).level, 'too_large')
  })

  it('warn before the limit', () => {
    assert.ok(UPLOAD_WARN_BYTES < UPLOAD_LIMIT_BYTES)
  })
})

describe('checkUploadSize', () => {
  it('is ok for a small recording and says nothing', () => {
    const c = checkUploadSize(500_000)
    assert.equal(c.level, 'ok')
    assert.equal(c.message, '')
    assert.equal(c.requestBytes, 500_000 + MULTIPART_OVERHEAD_BYTES)
  })

  it('warns near the limit, with the size and a plain instruction', () => {
    const c = checkUploadSize(UPLOAD_WARN_BYTES)
    assert.equal(c.level, 'near_limit')
    assert.match(c.message, /End Presentation/)
    assert.match(c.message, /MB/)
  })

  it('is still ok one byte below the warning size', () => {
    assert.equal(checkUploadSize(UPLOAD_WARN_BYTES - 1).level, 'ok')
  })

  it('accepts a recording that exactly fits, counting the multipart wrapper', () => {
    assert.equal(checkUploadSize(UPLOAD_LIMIT_BYTES - MULTIPART_OVERHEAD_BYTES).level, 'near_limit')
  })

  it('rejects a recording one byte over, and says it is kept in the tab', () => {
    const c = checkUploadSize(UPLOAD_LIMIT_BYTES - MULTIPART_OVERHEAD_BYTES + 1)
    assert.equal(c.level, 'too_large')
    assert.match(c.message, /cannot be sent/)
    assert.match(c.message, /held in this tab/)
    assert.match(c.message, /shorter/)
  })

  it('rejects the 19 MB recording the old default would make', () => {
    assert.equal(checkUploadSize(19_000_000).level, 'too_large')
  })

  it('treats an empty recording as ok (empty audio is handled elsewhere)', () => {
    assert.equal(checkUploadSize(0).level, 'ok')
  })
})
