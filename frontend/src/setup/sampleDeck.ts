import { FIXTURE_BACKGROUND, FIXTURE_FILE_NAME, FIXTURE_SLIDES } from '../fixtures'
import { MIN_PAGE_CHARS, type PdfResult } from './pdf'

/** The synthetic sample deck from /fixtures, in the same shape a real PDF extraction produces. It has no PDF file behind it. */
export function sampleDeckPdf(): PdfResult {
  return {
    fileName: FIXTURE_FILE_NAME,
    file: null,
    pageCount: FIXTURE_SLIDES.length,
    slides: FIXTURE_SLIDES,
    emptyPages: [],
    sparsePages: FIXTURE_SLIDES.filter((s) => s.text.length > 0 && s.text.length < MIN_PAGE_CHARS).map((s) => s.page),
    totalChars: FIXTURE_SLIDES.reduce((n, s) => n + s.text.length, 0),
  }
}

export const SAMPLE_DECK_BACKGROUND = FIXTURE_BACKGROUND

/** What the landing page hands to Setup: a PDF the visitor dropped, or a request for the sample deck. */
export type SetupIntake = { kind: 'file'; file: File } | { kind: 'sample' }
