import type { Slide } from './api'
import { FIXTURE_BACKGROUND, FIXTURE_SLIDES, FIXTURE_TRANSCRIPT } from '../fixtures'

// The sample deck is the synthetic fixture in /fixtures, so the test page and fixture mode share one source.
export const SAMPLE_BACKGROUND = FIXTURE_BACKGROUND
export const SAMPLE_SLIDES: Slide[] = FIXTURE_SLIDES
export const SAMPLE_TRANSCRIPT = FIXTURE_TRANSCRIPT

/** Appends filler appendix slides until the slide text reaches roughly `targetChars`. Used only to stress-test prompt size. */
export function padSlides(slides: Slide[], targetChars: number): Slide[] {
  const out = [...slides]
  let total = out.reduce((n, s) => n + s.text.length, 0)
  let page = slides.length + 1
  const filler =
    'Appendix note: sensor calibration was repeated weekly using a reference meter, readings were stored in a time-series database, and dashboards were refreshed every minute. '
  while (total < targetChars) {
    const text = `Appendix ${page - slides.length}\n${filler.repeat(4)}`
    out.push({ page, text })
    total += text.length
    page += 1
  }
  return out
}
