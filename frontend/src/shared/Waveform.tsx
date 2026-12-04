const BARS = 28

/** Decorative waveform. `active` animates it; the animation is switched off for prefers-reduced-motion in theme.css. */
export function Waveform({ active, label }: { active: boolean; label?: string }) {
  return (
    <div className="wave" data-active={active} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} style={{ animationDelay: `${((i * 137) % 900) / 1000}s`, animationDuration: `${0.8 + ((i * 53) % 50) / 100}s` }} />
      ))}
    </div>
  )
}
