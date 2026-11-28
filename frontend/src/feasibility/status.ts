import type { ConversationHistory } from './api'
import type { ScribeAnalysis } from './analyze'
import type { ItemKey, SeenError } from './useLabStore'
import type { RecordingResult } from '../shared/useRecorder'

export type Status = 'pass' | 'fail' | 'pending'
export type Answer = 'pending' | 'yes' | 'no'

export const CHECK_KEYS = [
  'agentSpokeFirst',
  'questionGrounded',
  'followUpAsked',
  'micWorked',
  'personaMatched',
  'noInterruptionDuringRecording',
] as const
export type CheckKey = (typeof CHECK_KEYS)[number]
export type Checks = Record<CheckKey, Answer>

export const LATENCY_TARGET_SECS = 15

export const ITEM_TITLES: Record<ItemKey, string> = {
  1: 'MediaRecorder recording in Chrome, format known',
  2: 'Scribe transcript with word timestamps (filler words reported)',
  3: 'Recording stream released, then agent session hears the microphone',
  4: 'Per-session system prompt override accepted (first-message override is not sent: plan-gated)',
  5: 'Agent speaks first (dashboard greeting), asks a grounded question after your reply, then a follow-up',
  6: 'Q&A transcript retrievable by a documented method',
  7: 'End Presentation to the agent greeting within target',
}

export interface ItemStatus {
  item: ItemKey
  title: string
  status: Status
  detail: string
}

export interface StatusInput {
  recording: RecordingResult | null
  scribe: ScribeAnalysis | null
  /** Errors from the current run only. */
  errors: SeenError[]
  connected: boolean
  qaEnded: boolean
  maxInputVolume: number
  history: ConversationHistory | null
  sdkTurns: number
  /** Seconds from End Presentation click to agent speech (the greeting). Null until measured. */
  latencySecs: number | null
  /** Seconds from End Presentation click to the agent's second message (its first question). */
  firstQuestionSecs: number | null
  /** False when the run had no recording, so the baseline was the session request and is not comparable. */
  latencyFromEndClick: boolean
  checks: Checks
}

const firstError = (errors: SeenError[], item: ItemKey) => errors.find((e) => e.item === item)
const errText = (e: SeenError) => `${e.code ?? 'error'}: ${e.message}`

export function deriveStatuses(i: StatusInput): ItemStatus[] {
  const out: ItemStatus[] = []
  const add = (item: ItemKey, status: Status, detail: string) => out.push({ item, title: ITEM_TITLES[item], status, detail })

  // 1. Recording
  const e1 = firstError(i.errors, 1)
  if (i.recording && i.recording.bytes > 0) {
    add(1, 'pass', `${i.recording.mimeType}, ${(i.recording.bytes / 1024).toFixed(0)} KB, ${(i.recording.durationMs / 1000).toFixed(1)} s.`)
  } else if (i.recording) {
    add(1, 'fail', 'The recording is empty (0 bytes).')
  } else if (e1) {
    add(1, 'fail', errText(e1))
  } else {
    add(1, 'pending', 'Record something with Start recording.')
  }

  // 2. Scribe
  const e2 = firstError(i.errors, 2)
  if (i.scribe) {
    const fillers = i.scribe.fillerCount > 0 ? `filler words kept (${i.scribe.fillerCount} found)` : 'no filler words detected (say um or uh to test)'
    if (i.scribe.wordsHaveTimestamps) add(2, 'pass', `${i.scribe.wordCount} words with start and end times; ${fillers}.`)
    else add(2, 'fail', 'Transcript came back without word-level start and end times.')
  } else if (e2) {
    add(2, 'fail', errText(e2))
  } else {
    add(2, 'pending', 'Needs a recording that has been transcribed.')
  }

  // 3. Microphone hand-off
  const e3 = firstError(i.errors, 3)
  if (i.recording && !i.recording.tracksEndedAfterStop) {
    add(3, 'fail', 'Some recorder tracks were still live after stop().')
  } else if (e3) {
    add(3, 'fail', errText(e3))
  } else if (!i.recording) {
    add(3, 'pending', 'Needs a real recording first, so the stream release can be checked.')
  } else if (!i.connected) {
    add(3, 'pending', 'Tracks released. Start the Q&A to test the agent microphone.')
  } else if (i.checks.micWorked === 'no') {
    add(3, 'fail', 'You reported that the agent did not hear you.')
  } else if (i.maxInputVolume > 0) {
    add(3, 'pass', `Tracks released and the SDK saw microphone input (max level ${i.maxInputVolume.toFixed(2)}).`)
  } else if (i.qaEnded) {
    add(3, 'fail', 'Q&A ended and the SDK never saw microphone input. If you did not speak, repeat the run.')
  } else {
    add(3, 'pending', 'Connected. Answer out loud so the input level can be measured.')
  }

  // 4. System prompt override. A rejected override closes the connection, which is recorded as an item-4 error.
  const e4 = firstError(i.errors, 4)
  if (e4) {
    add(4, 'fail', errText(e4))
  } else if (i.history?.overridesRecorded.prompt || (i.connected && i.checks.questionGrounded === 'yes')) {
    add(4, 'pass', i.history?.overridesRecorded.prompt ? 'ElevenLabs recorded the system-prompt override for this conversation.' : 'Connected without a rejection and the question was grounded in the slides.')
  } else if (i.connected) {
    add(4, 'pending', 'Connected with no rejection. Confirm by fetching the history or marking the question as grounded.')
  } else {
    add(4, 'pending', 'Start a Q&A to test the system-prompt override.')
  }

  // 5. Agent behaviour (manual)
  const behaviour: CheckKey[] = ['agentSpokeFirst', 'questionGrounded', 'followUpAsked']
  const no = behaviour.filter((k) => i.checks[k] === 'no')
  const open = behaviour.filter((k) => i.checks[k] === 'pending')
  if (no.length) add(5, 'fail', `Marked "no": ${no.join(', ')}.`)
  else if (open.length) add(5, 'pending', `Waiting for your observation: ${open.join(', ')}.`)
  else add(5, 'pass', 'All three observations marked yes.')

  // 6. Transcript retrieval
  const e6 = firstError(i.errors, 6)
  if (i.history?.status === 'failed') {
    add(6, 'fail', 'ElevenLabs reports the conversation as failed.')
  } else if (e6 && !i.history) {
    add(6, 'fail', errText(e6))
  } else if (i.history && i.history.status === 'done') {
    const h = i.history.transcript.length
    if (h === 0) add(6, 'fail', 'History status is done but its transcript is empty.')
    else if (i.sdkTurns === 0) add(6, 'fail', `History API returned ${h} turns but the SDK onMessage callback returned none.`)
    else add(6, 'pass', `SDK onMessage: ${i.sdkTurns} turns. History API: ${h} turns${h === i.sdkTurns ? ' (equal)' : ' (different, compare in the JSON)'}.`)
  } else if (i.history) {
    add(6, 'pending', `History status is "${i.history.status}", not done yet. Fetch it again.`)
  } else {
    add(6, 'pending', 'End the Q&A, then fetch the conversation history.')
  }

  // 7. Latency to the greeting. The first question needs your reply, so its time is reported but not judged.
  const q = i.firstQuestionSecs !== null ? ` First question at ${i.firstQuestionSecs.toFixed(1)} s, which includes your reply.` : ''
  if (i.latencySecs === null) {
    add(7, 'pending', 'Run End Presentation, then transcribe and start Q&A, and wait for the agent to speak.')
  } else if (!i.latencyFromEndClick) {
    add(7, 'pending', `Only measured from the session request (${i.latencySecs.toFixed(1)} s). Use a real recording for the real number.${q}`)
  } else if (i.latencySecs <= LATENCY_TARGET_SECS) {
    add(7, 'pass', `Greeting at ${i.latencySecs.toFixed(1)} s (target ${LATENCY_TARGET_SECS} s).${q}`)
  } else {
    add(7, 'fail', `Greeting at ${i.latencySecs.toFixed(1)} s is over the ${LATENCY_TARGET_SECS} s target.${q}`)
  }

  return out
}
