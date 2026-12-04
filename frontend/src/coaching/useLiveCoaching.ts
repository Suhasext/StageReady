import { useEffect, useReducer, useState } from 'react'
import type { PresentationResult } from '../presentation/transcript'
import type { SetupData } from '../setup/SetupPage'
import type { CoachingOption } from './coachingConfig'
import type { CoachingResult } from './coachingResult'
import type { CoachingLogEntry, DecisionEntry } from './coachingSession'
import { LiveCoachingController, type LiveSnapshot } from './live/liveCoachingController'

/**
 * Live coaching in real mode, for the page. All logic is in LiveCoachingController and CoachingSession; this hook only
 * exposes their state and actions. The interface is documented in the README ("Live coaching hook interface").
 */
export interface LiveCoachingApi {
  /** Phases, live status, timer, errors, notices, recording and results. */
  live: LiveSnapshot
  coach: {
    option: CoachingOption
    /** A comment is being fetched. */
    preparing: boolean
    /** A comment is being spoken. */
    speaking: boolean
    /** Newest first. */
    comments: CoachingLogEntry[]
    /** Newest first. */
    decisions: DecisionEntry[]
  }
  actions: {
    /** Start presenting (uses credits). `slide` is the slide showing now, from 1. */
    start: (slide: number) => void
    end: () => void
    slideChanged: (slide: number) => void
    coachMe: () => void
    setOption: (option: CoachingOption) => void
    retryTranscribe: () => void
    startOver: () => void
  }
}

export function useLiveCoaching(setup: SetupData, title: string, onResult: (presentation: PresentationResult, coaching: CoachingResult) => void): LiveCoachingApi {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [controller] = useState(() => new LiveCoachingController({ setup, title, onChange: rerender, onResult }))

  useEffect(() => {
    controller.attach()
    return () => controller.dispose()
  }, [controller])

  const { session } = controller
  return {
    live: controller.state,
    coach: { option: session.option, preparing: session.pending, speaking: session.speaking, comments: session.comments, decisions: session.decisions },
    actions: {
      start: (slide) => void controller.start(slide),
      end: () => void controller.end(),
      slideChanged: (slide) => controller.slideChanged(slide),
      coachMe: () => controller.coachMe(),
      setOption: (option) => controller.setOption(option),
      retryTranscribe: () => void controller.transcribe(),
      startOver: () => controller.startOver(),
    },
  }
}
