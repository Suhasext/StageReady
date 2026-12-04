import { useEffect } from 'react'
import { Btn } from './Btn'

/** Asks before leaving a screen that holds a live recording or voice session. Escape or "Stay here" keeps the session. */
export function ConfirmLeave({ destination, onStay, onLeave }: { destination: string; onStay: () => void; onLeave: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStay()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onStay])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(26, 26, 26, 0.35)' }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-body" className="card alt tilt-none max-w-md space-y-3">
        <h2 id="leave-title" className="text-3xl">
          Leave this session?
        </h2>
        <p id="leave-body">
          A recording or live voice session is in progress. If you go to {destination} now, it ends and what it captured may be lost.
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <Btn autoFocus onClick={onStay}>
            Stay here
          </Btn>
          <Btn variant="danger" onClick={onLeave}>
            Leave anyway
          </Btn>
        </div>
      </div>
    </div>
  )
}
