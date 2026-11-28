import { stripDeliveryTags } from '../feasibility/deliveryTags'
import type { Persona } from '../setup/personas'

export type QaSource = 'history' | 'sdk-fallback' | 'fixture'
export type EndedBy = 'user' | 'agent' | 'disconnect'

/** One turn from the live SDK callback. For display only, and never sent for evaluation. */
export interface LiveTurn {
  id: number
  role: 'user' | 'agent'
  /** Delivery tags removed. */
  text: string
  raw: string
}

/** One turn of the final transcript. */
export interface QaTurn {
  role: 'user' | 'agent'
  /** Delivery tags removed. */
  text: string
  /** Exactly as ElevenLabs returned it. */
  raw: string
  interrupted: boolean
  timeInCallSecs: number | null
}

export interface RawTurn {
  role: 'user' | 'agent'
  message: string
  interrupted: boolean
  timeInCallSecs: number | null
}

/** Everything Milestone 6 needs from the Q&A. Held in React state only. */
export interface QaResult {
  source: QaSource
  /** True when the transcript is the synthetic fixture. */
  fixture: boolean
  conversationId: string | null
  persona: Persona
  endedBy: EndedBy
  turns: QaTurn[]
  /** Clean transcript text: one "Audience:" or "Presenter:" line per turn, delivery tags removed, interrupted lines marked. */
  transcript: string
  /** The same turns exactly as returned, delivery tags included. */
  rawTranscript: string
  turnCount: number
  presenterTurns: number
  audienceTurns: number
  /** Measured in the app, from the voice connection to the end of the Q&A. */
  durationMs: number
  /** Call length reported by the conversation history API, when available. */
  historyDurationSecs: number | null
}

const label = (role: 'user' | 'agent') => (role === 'agent' ? 'Audience' : 'Presenter')

export function buildQaResult(args: {
  source: QaSource
  turns: RawTurn[]
  persona: Persona
  conversationId: string | null
  endedBy: EndedBy
  durationMs: number
  historyDurationSecs: number | null
}): QaResult {
  const turns: QaTurn[] = args.turns
    .map((t) => ({ role: t.role, text: stripDeliveryTags(t.message), raw: t.message, interrupted: t.interrupted, timeInCallSecs: t.timeInCallSecs }))
    .filter((t) => t.text.length > 0)
  return {
    source: args.source,
    fixture: args.source === 'fixture',
    conversationId: args.conversationId,
    persona: args.persona,
    endedBy: args.endedBy,
    turns,
    // "(interrupted)" uses round brackets so it is not mistaken for a delivery tag later.
    transcript: turns.map((t) => `${label(t.role)}: ${t.text}${t.interrupted ? ' (interrupted)' : ''}`).join('\n'),
    rawTranscript: args.turns.map((t) => `${label(t.role)}: ${t.message}`).join('\n'),
    turnCount: turns.length,
    presenterTurns: turns.filter((t) => t.role === 'user').length,
    audienceTurns: turns.filter((t) => t.role === 'agent').length,
    durationMs: args.durationMs,
    historyDurationSecs: args.historyDurationSecs,
  }
}

export const speakerLabel = label
