import { useCallback, useRef, useState } from 'react'

export interface QaTurn {
  role: 'user' | 'agent'
  message: string
  atMs: number
}

export type Marks = Partial<Record<
  | 'endClick'
  | 'recorderStopped'
  | 'transcribed'
  | 'sessionRequested'
  | 'sessionFetched'
  | 'startCalled'
  | 'connected'
  | 'firstAgentMessage'
  | 'firstSpeaking'
  | 'qaEnded',
  number
>>

export type MarkName = keyof Marks

/** The seven Milestone 2 items, numbered as in the task. */
export type ItemKey = 1 | 2 | 3 | 4 | 5 | 6 | 7

export interface SeenError {
  at: string
  /** Which run of the page produced it. A run starts with each Start recording or Q&A start. */
  run: number
  /** Where it came from, such as "end presentation", "fetch history" or "sdk". */
  source: string
  code: string | null
  status: number | null
  message: string
  /** Set when the error is evidence that a specific Milestone 2 item failed. */
  item?: ItemKey
}

/** Holds the log, machine-readable results, timing marks, SDK transcript and errors for the test page. */
export function useLabStore() {
  const [log, setLog] = useState<string[]>([])
  const [results, setResults] = useState<Record<string, unknown>>({})
  const [qa, setQa] = useState<QaTurn[]>([])
  const [marks, setMarks] = useState<Marks>({})
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [errors, setErrors] = useState<SeenError[]>([])
  const [runId, setRunId] = useState(0)
  const runRef = useRef(0)

  const addLog = useCallback((line: string) => {
    const stamp = new Date().toLocaleTimeString()
    setLog((prev) => [...prev, `${stamp}  ${line}`])
  }, [])

  const setSection = useCallback((name: string, value: unknown) => {
    setResults((prev) => ({ ...prev, [name]: value }))
  }, [])

  const clearSections = useCallback((names: string[]) => {
    setResults((prev) => {
      const next = { ...prev }
      for (const n of names) delete next[n]
      return next
    })
  }, [])

  const mark = useCallback((name: MarkName) => {
    const now = performance.now()
    setMarks((prev) => (prev[name] !== undefined ? prev : { ...prev, [name]: now }))
  }, [])

  const addQaTurn = useCallback((turn: Omit<QaTurn, 'atMs'>) => {
    setQa((prev) => [...prev, { ...turn, atMs: performance.now() }])
  }, [])

  const addError = useCallback((e: Omit<SeenError, 'at' | 'run'>) => {
    setErrors((prev) => [...prev, { at: new Date().toISOString(), run: runRef.current, ...e }])
  }, [])

  const resetRun = useCallback(() => {
    runRef.current += 1
    setRunId(runRef.current)
    setMarks({})
    setQa([])
    setConversationId(null)
  }, [])

  return {
    log,
    results,
    qa,
    marks,
    conversationId,
    errors,
    runId,
    setConversationId,
    addLog,
    setSection,
    clearSections,
    mark,
    addQaTurn,
    addError,
    resetRun,
  }
}

export type LabStore = ReturnType<typeof useLabStore>
