// Live coaching constants (PRD v2.0 FR-11 and FR-12). This is the only place these numbers are defined.
// Every value is a starting value that can be tuned here without touching other files.
// The backend never reads this file. It receives `maxFeedbackWords` in the request and clamps it.

/** The two presentation modes on the Setup page (PRD FR-09). Silent is the default. */
export type PresentationMode = 'silent' | 'coaching'
export const DEFAULT_PRESENTATION_MODE: PresentationMode = 'silent'

/** Which slides can get automatic feedback (PRD FR-09). Used from build step 3 on. */
export type CoachingOption = 'every_slide' | 'on_problem'
export const DEFAULT_COACHING_OPTION: CoachingOption = 'on_problem'

// Pace, computed by the app as words per minute (words on the slide divided by time on the slide).
/** Above this is "too fast". */
export const PACE_TOO_FAST_WPM = 170
/** Below this is "too slow". */
export const PACE_TOO_SLOW_WPM = 110

// Guardrails against nagging (FR-12).
/** Feedback only if the presenter spoke at least this many words on the slide. */
export const MIN_WORDS_PER_SLIDE = 20
/** Ignore slides the presenter left within this many seconds (fast flicking). */
export const MIN_SLIDE_DWELL_SECONDS = 5
/** Minimum seconds between the end of one feedback turn and the start of the next. */
export const COACHING_COOLDOWN_SECONDS = 30

// Feedback size (FR-11).
/** About this many seconds of speech. */
export const FEEDBACK_MAX_SECONDS = 15
/** The word cap that enforces the 15 seconds. Sent to the backend as `maxFeedbackWords`. */
export const FEEDBACK_MAX_WORDS = 35

/** The presenter counts as mid-sentence while the live transcript changed within this many milliseconds. */
export const COACHING_SPEECH_PAUSE_MS = 1500

/**
 * Session cap for live coaching, in seconds. It will be passed as `max_session_duration_seconds` when the
 * Scribe Realtime token is created (build step 3), so ElevenLabs enforces it. Only coaching ends at the cap.
 */
export const COACHING_SESSION_CAP_SECONDS = 600

// Simulation panel (fixture mode only). These numbers only drive the simulated speech buttons. The coach never reads them.
/** A normal speaking pace, between the slow and fast thresholds. */
export const SIM_NORMAL_WPM = 150
/** Above PACE_TOO_FAST_WPM. */
export const SIM_FAST_WPM = 190
/** Below PACE_TOO_SLOW_WPM. */
export const SIM_SLOW_WPM = 90
/** Words added by the "Add 40 words" buttons. At least MIN_WORDS_PER_SLIDE. */
export const SIM_BURST_WORDS = 40
/** Words added by the "Add 10 words" button. Below MIN_WORDS_PER_SLIDE. */
export const SIM_SHORT_WORDS = 10
/** Seconds added to the simulated clock by the "Wait" button. */
export const SIM_WAIT_SECONDS = 10
