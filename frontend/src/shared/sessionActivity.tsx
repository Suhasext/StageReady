import { createContext, useContext, useEffect } from 'react'
import { setRecordingActive } from './sound'

/**
 * Lets a screen tell the app that it holds something live (a recording or a voice session), so App can ask before the
 * user navigates away. The screen only reports; App owns the prompt and the navigation.
 */
export interface SessionActivity {
  setActive: (active: boolean) => void
}

export const SessionActivityContext = createContext<SessionActivity>({ setActive: () => {} })

/** Report `active` while this screen is mounted. It is cleared again when the screen unmounts. */
export function useSessionActivity(active: boolean) {
  const { setActive } = useContext(SessionActivityContext)
  useEffect(() => {
    setActive(active)
    return () => setActive(false)
  }, [active, setActive])
}

/**
 * Report that the microphone is open (a recording, the live coaching mic or a live voice Q&A) while this screen is mounted.
 * UI sound effects are silent while it is true, and it is cleared when the screen unmounts.
 */
export function useMicOpen(open: boolean) {
  useEffect(() => {
    setRecordingActive(open)
    return () => setRecordingActive(false)
  }, [open])
}