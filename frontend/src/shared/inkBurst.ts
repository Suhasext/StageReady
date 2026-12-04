// A small hand-drawn "ink tick" burst at the click point: a few sketchy strokes radiating outward and fading in 300 ms.
// It is a throwaway SVG element with pointer-events off, so it never blocks a click. It is skipped for reduced motion.

const SVG_NS = 'http://www.w3.org/2000/svg'
const SIZE = 72
const LIFETIME_MS = 320
/** What counts as clickable for the burst. Disabled and aria-disabled controls are skipped. */
const CLICKABLE = 'button, [role="radio"], summary, a[href]'

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Draws one burst centred on viewport coordinates (x, y). */
export function spawnInkBurst(x: number, y: number) {
  if (reducedMotion()) return
  const c = SIZE / 2
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`)
  svg.setAttribute('width', String(SIZE))
  svg.setAttribute('height', String(SIZE))
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('ink-burst')
  svg.style.left = `${x - c}px`
  svg.style.top = `${y - c}px`

  const ticks = 4 + Math.round(Math.random()) // 4 or 5
  const offset = Math.random() * 360
  for (let i = 0; i < ticks; i++) {
    const angle = ((offset + (i * 360) / ticks + (Math.random() - 0.5) * 28) * Math.PI) / 180
    const inner = 9 + Math.random() * 3
    const outer = 18 + Math.random() * 7
    const bend = (Math.random() - 0.5) * 5
    const px = (r: number, side = 0) => c + Math.cos(angle) * r - Math.sin(angle) * side
    const py = (r: number, side = 0) => c + Math.sin(angle) * r + Math.cos(angle) * side
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute(
      'd',
      `M ${px(inner).toFixed(1)} ${py(inner).toFixed(1)} Q ${px((inner + outer) / 2, bend).toFixed(1)} ${py((inner + outer) / 2, bend).toFixed(1)} ${px(outer).toFixed(1)} ${py(outer).toFixed(1)}`,
    )
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', i % 2 === 0 ? '#1A1A1A' : '#8B4513')
    path.setAttribute('stroke-width', '1.8')
    path.setAttribute('stroke-linecap', 'round')
    svg.appendChild(path)
  }
  document.body.appendChild(svg)
  window.setTimeout(() => svg.remove(), LIFETIME_MS)
}

/**
 * Starts one document-level click listener that draws a burst for any button, card, summary or link.
 * Disabled buttons never produce a click, and aria-disabled controls are skipped here. Returns the cleanup.
 */
export function installInkBursts(): () => void {
  const onClick = (e: MouseEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    const el = target.closest(CLICKABLE)
    if (!el || el.matches(':disabled, [aria-disabled="true"]')) return
    let { clientX: x, clientY: y } = e
    // A keyboard click (Enter or Space) has no pointer position, so burst from the middle of the control.
    if (e.detail === 0 || (x === 0 && y === 0)) {
      const r = el.getBoundingClientRect()
      x = r.left + r.width / 2
      y = r.top + r.height / 2
    }
    spawnInkBurst(x, y)
  }
  document.addEventListener('click', onClick)
  return () => document.removeEventListener('click', onClick)
}
