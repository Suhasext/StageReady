import { useState } from 'react'
import { PreflightStatus } from '../setup/PreflightStatus'
import { LABS_ENABLED } from './buildFlags'
import { playCardTap } from './sound'

/** Paperclip icon for the drawer handle. */
function Paperclip() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M8 12.5 15.5 5a3.5 3.5 0 0 1 5 5l-9.5 9.5a5.5 5.5 0 0 1-7.8-7.8L11 2.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(0 1)"
      />
    </svg>
  )
}

/**
 * The collapsible bottom-corner "Dev / Lab" drawer. It holds everything that is not part of the presenter's flow:
 * the global Fixture mode switch, the backend status check and the links to the two lab pages.
 * The backend check only runs once the drawer is open.
 */
export function DevDrawer({ fixtureMode, onFixtureChange }: { fixtureMode: boolean; onFixtureChange: (on: boolean) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <aside className="dev-drawer" aria-label="Developer tools">
      {open && (
        <div id="dev-panel" className="card small alt dev-panel space-y-3" style={{ ['--tilt' as string]: '0.4deg' }}>
          <h2 className="text-2xl">Dev / Lab</h2>

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={fixtureMode} onChange={(e) => {
                playCardTap()
                onFixtureChange(e.target.checked)
              }} />
            <span>
              <b>Fixture mode</b> ({fixtureMode ? 'on' : 'off'})
              <span className="t-pencil block">Replay synthetic test data from /fixtures instead of calling ElevenLabs or Gemini.</span>
            </span>
          </label>

          <PreflightStatus fixtureMode={fixtureMode} />

          {LABS_ENABLED && (
            <div className="space-y-1 text-sm">
              <p className="font-semibold">Lab pages (open in a new tab, they can use credits)</p>
              <ul className="list-disc pl-5">
                <li>
                  <a href="/lab" target="_blank" rel="noreferrer">
                    Voice feasibility lab
                  </a>
                </li>
                <li>
                  <a href="/coach-lab" target="_blank" rel="noreferrer">
                    Live coaching spike lab
                  </a>
                </li>
              </ul>
            </div>
          )}
        </div>
      )}
      <button type="button" className="btn btn-plain btn-sm" aria-expanded={open} aria-controls="dev-panel" onClick={() => {
          playCardTap()
          setOpen((o) => !o)
        }}>
        <Paperclip />
        Dev / Lab{fixtureMode ? ' · fixture on' : ''}
      </button>
    </aside>
  )
}
