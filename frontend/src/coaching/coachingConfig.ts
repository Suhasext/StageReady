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
/** How long the fixture coach "thinks" before its fixed reply appears, so the waiting state is visible. */
export const FIXTURE_REPLY_DELAY_MS = 400

/**
 * How spoken words are given to slides while the presenter is talking. Change this one value to switch method.
 * Only "arrival" is built: a word goes to the slide showing when the word arrived. The word times that Scribe
 * reports are not needed. The other names are reserved for the methods compared in the /coach-lab spike.
 */
export type SlideAssignmentMethod = 'arrival' | 'timestamp' | 'segment'
export const SLIDE_ASSIGNMENT_METHOD: SlideAssignmentMethod = 'arrival'

// Live spike (the /coach-lab page only, build step 3). The coach itself never reads these.
/** The spike stops live transcription after this many seconds (2 minutes). The token cap is the smaller of this and COACHING_SESSION_CAP_SECONDS. */
export const SPIKE_MAX_LIVE_SECONDS = 120
/** Scribe Realtime VAD: silence that ends a segment. Shared by Live coaching and the spike. */
export const SPIKE_VAD_SILENCE_SECONDS = 1
/** Length of each microphone chunk sent to Scribe Realtime. Shared by Live coaching and the spike. */
export const SPIKE_CHUNK_MS = 100
/** The audio is sent as PCM 16-bit mono at this rate. Shared by Live coaching and the spike. */
export const SPIKE_SAMPLE_RATE = 16000
/** Microphone level (0 to 1) that counts as the start of speech, for the delay measurement only. */
export const SPIKE_ONSET_RMS = 0.02
/** Quiet time before the next speech start counts as a new utterance, for the delay measurement only. */
export const SPIKE_ONSET_QUIET_MS = 1200
/** After Stop, how long to wait for the last segment to be committed. */
export const SPIKE_TAIL_WAIT_MS = 3000
/** The one fixed line spoken by "Speak test line". Must stay within FEEDBACK_MAX_WORDS words. */
export const SPIKE_TEST_LINE = 'On that last slide, you went a little fast. Try pausing after each key point.'

// Live coaching in real mode (build step 6). The audio settings are the ones verified in the step 3 spike run.
/** Scribe Realtime VAD silence that ends a segment, in seconds. The API accepts 0.3 to 3.0. */
export const LIVE_VAD_SILENCE_SECONDS = SPIKE_VAD_SILENCE_SECONDS
/** Microphone chunk length sent to Scribe Realtime. The docs recommend 0.1 to 1 second. */
export const LIVE_CHUNK_MS = SPIKE_CHUNK_MS
/** PCM 16-bit mono at this rate, the format the docs recommend. */
export const LIVE_SAMPLE_RATE = SPIKE_SAMPLE_RATE
/** After End Presentation, how long to wait for the last live segment after commit(). */
export const LIVE_TAIL_WAIT_MS = SPIKE_TAIL_WAIT_MS
/** Words that arrive this long after the coach's audio ends are still treated as possible echo and not counted. */
export const ECHO_TAIL_MS = 800
/** The page stops the session this many seconds before the token's server-side cap, so it ends cleanly first. */
export const LIVE_CAP_MARGIN_SECONDS = 2
