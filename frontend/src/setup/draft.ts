import { DEFAULT_PRESENTATION_MODE, type PresentationMode } from '../coaching/coachingConfig'
import type { PdfResult } from './pdf'
import type { Persona } from './personas'

/** The Setup form as the user left it. App holds it, so it survives leaving the Setup screen and coming back. */
export interface SetupDraft {
  pdf: PdfResult | null
  background: string
  persona: Persona | null
  mode: PresentationMode
}

export const EMPTY_DRAFT: SetupDraft = { pdf: null, background: '', persona: null, mode: DEFAULT_PRESENTATION_MODE }
