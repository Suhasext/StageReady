import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Btn } from './Btn'
import { cancelAccessCode, isAccessDialogOpen, subscribeAccessCode, submitAccessCode } from './accessCode'

/** Asks for the shared demo access code. The code stays in memory (see accessCode.ts) and is never shown after it is typed. */
export function AccessCodeDialog() {
  const open = useSyncExternalStore(subscribeAccessCode, isAccessDialogOpen)
  return open ? <Dialog /> : null
}

function Dialog() {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelAccessCode()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setChecking(true)
    setError(null)
    const result = await submitAccessCode(value)
    setChecking(false)
    if (!result.ok) setError(result.message)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(26, 26, 26, 0.35)' }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="code-title"
        aria-describedby="code-body"
        onSubmit={(e) => void submit(e)}
        className="card alt tilt-none w-full max-w-md space-y-3"
      >
        <h2 id="code-title" className="text-3xl">
          Enter the demo code
        </h2>
        <p id="code-body" className="t-pencil text-sm">
          This demo uses shared speech and AI services, so it asks for an access code before anything that uses them. Ask whoever shared the link. The code is kept in this tab only and is forgotten when you reload.
        </p>
        <label htmlFor="demo-code" className="block text-sm font-semibold">
          Access code
        </label>
        <input
          id="demo-code"
          type="password"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          className="field"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {error && (
          <p role="alert" data-tone="error" className="callout">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Btn variant="plain" onClick={cancelAccessCode}>
            Cancel
          </Btn>
          <button type="submit" className="btn btn-primary" disabled={checking}>
            {checking ? 'Checking…' : 'Continue'}
          </button>
        </div>
      </form>
    </div>
  )
}
