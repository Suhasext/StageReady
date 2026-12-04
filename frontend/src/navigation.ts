// Pure navigation rules: which screen a URL hash means, and which screens the session allows. No React and no browser calls,
// so the rules are unit tested (navigation.test.ts).

export type View = 'landing' | 'setup' | 'presentation' | 'qa' | 'report'
export type StepKey = 'home' | 'setup' | 'stage' | 'qa' | 'report'

/** The screens in flow order. A screen's index is also its step number in the top bar. */
export const VIEW_ORDER: readonly View[] = ['landing', 'setup', 'presentation', 'qa', 'report']

export const VIEW_STEP: Record<View, StepKey> = { landing: 'home', setup: 'setup', presentation: 'stage', qa: 'qa', report: 'report' }
export const STEP_VIEW: Record<StepKey, View> = { home: 'landing', setup: 'setup', stage: 'presentation', qa: 'qa', report: 'report' }

/** Hash routes. A hash never reaches the server, so a refresh cannot 404. */
export const VIEW_HASH: Record<View, string> = {
  landing: '#/',
  setup: '#/setup',
  presentation: '#/stage',
  qa: '#/qa',
  report: '#/report',
}

/** The screen a hash names. An empty or unknown hash means the landing page. */
export function viewFromHash(hash: string): View {
  const route = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase()
  return VIEW_ORDER.find((v) => VIEW_HASH[v] === `#/${route}`) ?? 'landing'
}

/** What the session holds right now. Everything here lives in memory, so a page refresh starts from all false. */
export interface Progress {
  /** A PDF is loaded in the Setup draft or in the started session. */
  hasSlides: boolean
  /** Start Presentation was clicked: slides and an audience are committed. */
  hasSetup: boolean
  /** A presentation transcript exists. */
  hasTranscript: boolean
  /** A report has been requested (loading, failed or done). */
  hasReport: boolean
}

/**
 * The screen to show when `requested` is asked for. A screen whose prerequisites are missing falls back to the nearest
 * earlier screen that works: Report to Q&A to Stage, then Setup if slides are loaded, otherwise Home.
 */
export function resolveView(requested: View, p: Progress): View {
  switch (requested) {
    case 'landing':
    case 'setup':
      return requested
    case 'presentation':
      return p.hasSetup ? 'presentation' : p.hasSlides ? 'setup' : 'landing'
    case 'qa':
      return p.hasSetup && p.hasTranscript ? 'qa' : resolveView('presentation', p)
    case 'report':
      return p.hasSetup && p.hasTranscript && p.hasReport ? 'report' : resolveView('qa', p)
  }
}

export const stepIndex = (view: View) => VIEW_ORDER.indexOf(view)

/**
 * Whether the top bar may jump to `view`. Home and Setup are always open. Later screens need their prerequisites and must
 * already have been reached (`maxIndex` is the furthest step visited), so Q&A is not skipped past the Continue button.
 */
export function isViewReachable(view: View, p: Progress, maxIndex: number): boolean {
  if (resolveView(view, p) !== view) return false
  return view === 'landing' || view === 'setup' || stepIndex(view) <= maxIndex
}
