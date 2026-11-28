import type { ConversationHistory } from '../feasibility/api'
import { classifyKnown, fromApiError, safeDetail, type QaError } from './errors'

export const HISTORY_TIMEOUT_MS = 30_000
export const HISTORY_POLL_MS = 2_000

export type PollOutcome = { ok: true; history: ConversationHistory } | { ok: false; error: QaError }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Backend codes that mean "try again shortly". Any other error will not fix itself, so polling stops. */
const TRANSIENT = new Set(['history_not_ready', 'history_unreachable', 'network'])

/**
 * Polls the history route until ElevenLabs reports the conversation as done, or until the timeout.
 * `load` fetches the history once. `isActive` returns false when the page has gone, which stops the loop.
 */
export async function pollHistory(
  load: () => Promise<ConversationHistory>,
  isActive: () => boolean,
  options: { pollMs?: number; timeoutMs?: number } = {},
): Promise<PollOutcome> {
  const pollMs = options.pollMs ?? HISTORY_POLL_MS
  const timeoutMs = options.timeoutMs ?? HISTORY_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  let last: QaError | null = null
  while (isActive()) {
    try {
      const history = await load()
      if (history.ready) return { ok: true, history }
      if (history.status === 'failed') {
        const reason = history.error?.reason ?? ''
        return {
          ok: false,
          error: classifyKnown(reason) ?? {
            code: 'history_failed',
            message: 'ElevenLabs reports that the conversation failed, so the final transcript is not available.',
            detail: reason ? safeDetail(reason) : undefined,
          },
        }
      }
    } catch (err) {
      const e = fromApiError(err)
      if (!TRANSIENT.has(String(e.code))) return { ok: false, error: e }
      last = e
    }
    if (Date.now() >= deadline) {
      return {
        ok: false,
        error:
          last && last.code !== 'history_not_ready'
            ? last
            : {
                code: 'history_not_ready',
                message: `ElevenLabs had not finished preparing the transcript after ${Math.round(timeoutMs / 1000)} seconds. Retry in a moment.`,
              },
      }
    }
    await sleep(pollMs)
  }
  return { ok: false, error: { code: 'unknown', message: 'Stopped.' } }
}
