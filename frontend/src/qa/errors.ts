import { ApiRequestError } from '../feasibility/api'

export type QaErrorCode =
  | 'agent_not_configured'
  | 'agent_auth'
  | 'agent_not_found'
  | 'agent_unavailable'
  | 'overrides_rejected'
  | 'quota_exceeded'
  | 'mic_denied'
  | 'mic_not_found'
  | 'mic_not_released'
  | 'connection_failed'
  | 'disconnected'
  | 'network'
  | 'history_not_ready'
  | 'history_failed'
  | 'qa_empty'
  | 'unknown'

export interface QaError {
  /** A backend error code or one of QaErrorCode. Shown in the UI so different failures are easy to tell apart. */
  code: QaErrorCode | string
  message: string
  /** Short technical detail, with any URL removed. */
  detail?: string
}

const QUOTA_MESSAGE =
  'Your ElevenLabs quota is used up, so the voice session cannot run. Wait for the quota to reset or upgrade the plan, then retry. Fixture mode lets you test without credits.'

/** Removes URLs (a signed URL carries a token) and shortens a technical message so it is safe to show. */
export function safeDetail(text: string): string {
  return text.replace(/\b(?:wss?|https?):\/\/\S+/gi, '[url]').replace(/\s+/g, ' ').trim().slice(0, 240)
}

/** Recognises the failures ElevenLabs reports through the SDK as free text. Returns null when the text is not a known case. */
export function classifyKnown(raw: string): QaError | null {
  const detail = safeDetail(raw)
  if (!detail) return null
  if (/quota/i.test(detail)) return { code: 'quota_exceeded', message: QUOTA_MESSAGE, detail }
  if (/override/i.test(detail)) {
    return {
      code: 'overrides_rejected',
      message:
        "ElevenLabs rejected the session settings that StageReady sends (the system prompt override). In the ElevenLabs dashboard, open the agent's Security tab, turn on the System prompt override, then retry. The first-message override is not used.",
      detail,
    }
  }
  if (/agent/i.test(detail) && /(not available|unavailable|not found|does not exist|not exist)/i.test(detail)) {
    return {
      code: 'agent_unavailable',
      message:
        'The AI agent is not available. ElevenLabs could not reach the configured agent. Check that ELEVENLABS_AGENT_ID is correct and that the agent exists in your ElevenLabs account, then retry.',
      detail,
    }
  }
  if (/(permission|notallowed|denied)/i.test(detail) && /(micro|audio|device|permission)/i.test(detail)) {
    return { code: 'mic_denied', message: MIC_DENIED_MESSAGE, detail }
  }
  return null
}

const MIC_DENIED_MESSAGE =
  "Microphone access was blocked. Click the camera or lock icon in Chrome's address bar, allow the microphone for this site, then try again."

/** The SDK reports an agent that hit its configured time limit as an error disconnect with this context type. */
export const MAX_DURATION_CONTEXT = 'max_duration_exceeded'
export const MAX_DURATION_MESSAGE =
  'The call reached the maximum conversation length set on the agent, so ElevenLabs ended it. What was said so far is kept. The limit is a setting on the agent in the ElevenLabs dashboard.'

/** A message reported by the SDK while connecting or during the call. */
export function fromSdkMessage(raw: string, stage: 'connect' | 'live'): QaError {
  const known = classifyKnown(raw)
  if (known) return known
  const detail = safeDetail(raw) || undefined
  return stage === 'connect'
    ? { code: 'connection_failed', message: 'The voice connection could not be started. Check your internet connection, then retry.', detail }
    : { code: 'disconnected', message: 'The voice connection dropped unexpectedly. StageReady will fetch what was said so far.', detail }
}

/** A failure from getUserMedia. */
export function fromMicError(err: unknown): QaError {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return { code: 'mic_denied', message: MIC_DENIED_MESSAGE }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return { code: 'mic_not_found', message: 'No microphone was found. Plug one in or choose one in Chrome settings, then try again.' }
  }
  return { code: 'mic_denied', message: 'The microphone could not be opened. Close other apps or tabs that use it, then try again.' }
}

/** A failure from one of our backend routes. The backend already words these in plain language. */
export function fromApiError(err: unknown): QaError {
  if (err instanceof ApiRequestError) {
    if (err.code === 'backend_unreachable') return { code: 'network', message: err.message }
    return { code: err.code, message: err.message }
  }
  return { code: 'unknown', message: err instanceof Error ? err.message : 'Something went wrong.' }
}
