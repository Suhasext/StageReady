import { useEffect, useState, useSyncExternalStore } from 'react'
import { type StepKey } from '../navigation'
import { isMuted, playSquishThock, subscribeMute, toggleMute } from './sound'

const STEPS: { key: StepKey; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'setup', label: 'Setup' },
  { key: 'stage', label: 'Stage' },
  { key: 'qa', label: 'Q&A' },
  { key: 'report', label: 'Report' },
]

/** The sketchbook mark: a hand-drawn spotlight over a small stage. */
function Mark() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden="true">
      <path d="M5 28 C 10 26, 22 27, 29 28" stroke="#1A1A1A" strokeWidth="2" strokeLinecap="round" />
      <path d="M17 4 L 8 25 L 26 25 Z" fill="#D4C4A8" stroke="#1A1A1A" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="17" cy="6" r="3" fill="#C4A77D" stroke="#1A1A1A" strokeWidth="1.8" />
      <path d="M13 21 C 15 19, 19 19, 21 21" stroke="#8B4513" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

/** A hand-drawn speaker. Sound on shows sound waves, sound off shows a cross. */
function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9.5 L8 9.2 L12.5 5.5 C13 5.1 13.6 5.4 13.6 6 L13.4 18 C13.4 18.6 12.9 18.9 12.4 18.5 L8 14.9 L4 14.6 Z" />
      {muted ? (
        <path d="M17 9.5 L21.5 14.5 M21.5 9.5 L17 14.5" stroke="#8B4513" />
      ) : (
        <>
          <path d="M16.5 9.2 C17.7 10.6 17.7 13.4 16.5 14.8" />
          <path d="M19 7 C21.3 9.6 21.3 14.4 19 17" />
        </>
      )}
    </svg>
  )
}

/** The sound effects switch. The choice is remembered on this device. */
function SoundToggle() {
  const muted = useSyncExternalStore(subscribeMute, isMuted)
  return (
    <button
      type="button"
      className="btn btn-plain !p-2"
      aria-label="Toggle sound effects"
      aria-pressed={!muted}
      title={muted ? 'Sound effects are off' : 'Sound effects are on'}
      onClick={() => {
        // Turning sound on plays a sample so the user hears that it works.
        if (!toggleMute()) playSquishThock()
      }}
    >
      <SpeakerIcon muted={muted} />
    </button>
  )
}

/**
 * The top bar: the StageReady mark and the step progress. `step` is null on the lab pages, which are not part of the flow.
 * A step is a button when `isUnlocked` says it can be opened. A locked step stays visible, muted, with aria-disabled.
 */
export function TopBar({
  step,
  fixtureMode,
  isUnlocked,
  onStep,
}: {
  step: StepKey | null
  fixtureMode: boolean
  isUnlocked: (key: StepKey) => boolean
  onStep: (key: StepKey) => void
}) {
  const current = STEPS.findIndex((s) => s.key === step)
  // Once the page has scrolled a little, the bar gets a hairline border and a soft shadow.
  const [scrolled, setScrolled] = useState(() => window.scrollY > 12)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  // On a narrow window the steps scroll sideways, so keep the current one in view.
  useEffect(() => {
    document.querySelector('.topbar .step[aria-current="step"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [step])
  return (
    <header className={`topbar ${scrolled ? 'header--scrolled' : ''}`}>
      <div className="topbar-brand">
        <Mark />
        <span className="brand-name hand text-3xl leading-none" style={{ transform: 'rotate(-0.8deg)' }}>
          StageReady
        </span>
        {fixtureMode && (
          <span className="badge" data-tone="live" title="Synthetic test data is replayed. No ElevenLabs or Gemini calls are made.">
            Fixture mode
          </span>
        )}
      </div>
      <div className="topbar-right">
      {step && (
        <nav aria-label="Progress" className="topbar-nav">
          <ol className="steps">
            {STEPS.map((s, i) => {
              const isCurrent = i === current
              const open = isCurrent || isUnlocked(s.key)
              return (
                <li key={s.key} className="step-item">
                  <button
                    type="button"
                    className={`step ${open ? 'pressable' : ''}`}
                    data-state={isCurrent ? 'current' : !open ? 'locked' : i < current ? 'done' : 'open'}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-disabled={open ? undefined : true}
                    title={open ? undefined : 'Finish the earlier steps to unlock this one.'}
                    onClick={() => {
                      if (open && !isCurrent) onStep(s.key)
                    }}
                  >
                    {i < current && open && <span aria-hidden="true">✓</span>}
                    {s.label}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
      )}
      <div className="shrink-0">
        <SoundToggle />
      </div>
      </div>
    </header>
  )
}
