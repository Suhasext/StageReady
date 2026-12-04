import { accessHeaders, forgetAccessCode } from '../shared/accessCode.ts'
import { checkUploadSize } from '../shared/uploadSize.ts'

export interface Slide {
  page: number
  text: string
}

export type Persona = 'professor' | 'investor' | 'beginner' | 'interviewer'
export type Connection = 'websocket' | 'webrtc'

/** Error from a backend call. Keeps the HTTP status and the server's error code for the results JSON. */
export class ApiRequestError extends Error {
  readonly code: string
  readonly status: number | null
  /** Counts and timings the backend attached to a failed report (never content). Shown in the Report page's Details. */
  readonly diagnostics: unknown

  constructor(message: string, code: string, status: number | null, diagnostics?: unknown) {
    super(message)
    this.code = code
    this.status = status
    this.diagnostics = diagnostics
  }
}

export interface Health {
  status: string
  /** True when the backend wants the demo access code (Vercel demo). */
  accessCodeRequired?: boolean
  /** Only present for a caller the backend trusts (no code set, or the right code sent). */
  configured?: { elevenLabsKey: boolean; elevenLabsAgentId: boolean; geminiKey: boolean }
}

export interface ScribeWord {
  text: string
  type: string
  start: number | null
  end: number | null
  logprob: number | null
}

export interface TranscribeResult {
  model: string
  text: string
  languageCode: string | null
  languageProbability: number | null
  audioDurationSecs: number | null
  upstreamMs: number
  upload: { mimeType: string; bytes: number }
  fieldsReceived: { response: string[]; word: string[] }
  words: ScribeWord[]
}

export interface AgentSession {
  connection: Connection
  signedUrl?: string
  conversationToken?: string
  conversationId?: string
  overrides: { agent: { prompt: { prompt: string } } }
  promptChars: number
}

export interface HistoryTurn {
  role: 'user' | 'agent'
  message: string
  timeInCallSecs: number | null
  interrupted: boolean
}

export interface ConversationHistory {
  status: string | null
  /** True once ElevenLabs reports the conversation as done. Poll until then. */
  ready: boolean
  durationSecs: number | null
  terminationReason: string | null
  /** Error ElevenLabs recorded for the conversation, if any. */
  error: { code: number | null; reason: string | null } | null
  overridesRecorded: { prompt: boolean; firstMessage: boolean }
  transcript: HistoryTurn[]
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  // The demo access code, when one was entered, goes on every API call. It is never logged.
  const headers = new Headers(init?.headers)
  for (const [name, value] of Object.entries(accessHeaders())) headers.set(name, value)
  try {
    res = await fetch(path, { ...init, headers })
  } catch {
    throw new ApiRequestError('Cannot reach the backend. Is it running (npm run dev in /backend)?', 'backend_unreachable', null)
  }
  if (!res.ok) {
    let message = `Request failed (HTTP ${res.status}).`
    let code = `http_${res.status}`
    let diagnostics: unknown
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string; detail?: string; diagnostics?: unknown } }
      if (body.error?.code) code = body.error.code
      diagnostics = body.error?.diagnostics
      if (body.error?.message) {
        message = body.error.message + (body.error.detail ? ` (${body.error.detail})` : '')
      }
    } catch {
      // keep the generic message
    }
    // A code the backend no longer accepts is forgotten, so the next credit-spending action asks for it again.
    if (code === 'access_code_invalid' || code === 'access_code_required') forgetAccessCode()
    throw new ApiRequestError(message, code, res.status, diagnostics)
  }
  return (await res.json()) as T
}

export const getHealth = () => request<Health>('/api/health')

export function transcribeAudio(blob: Blob): Promise<TranscribeResult> {
  // Vercel rejects a request body over 4.5 MB. Check first, so the recording stays in memory and the user gets a clear message.
  const size = checkUploadSize(blob.size)
  if (size.level === 'too_large') return Promise.reject(new ApiRequestError(size.message, 'recording_too_large', null))
  const form = new FormData()
  form.append('audio', blob, 'presentation')
  return request<TranscribeResult>('/api/transcribe', { method: 'POST', body: form })
}

export interface SessionRequest {
  persona: Persona
  background: string
  slides: Slide[]
  transcript: string
  connection: Connection
}

export const createAgentSession = (body: SessionRequest) =>
  request<AgentSession>('/api/agent/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

export const getConversation = (id: string) =>
  request<ConversationHistory>(`/api/agent/conversation/${encodeURIComponent(id)}`)
