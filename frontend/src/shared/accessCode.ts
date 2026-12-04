// The shared demo access code (Vercel demo only). It is held in memory in this tab: never in localStorage, sessionStorage,
// a cookie or the URL, and never logged. A reload forgets it and the page asks again.
//
// The backend says whether it needs a code (GET /api/health, `accessCodeRequired`). The page asks once, before the first action that
// spends credits (see ensureAccessCode), checks the code against a route that spends nothing, and then sends it in the
// `x-demo-code` header on every API call. The store is a module, not React state, because the fetch helpers are not components;
// React reads it through useSyncExternalStore (AccessCodeDialog).

const HEADER = 'x-demo-code'

let code: string | null = null
/** Whether the backend asked for a code. null until the first check. */
let required: boolean | null = null
let dialogOpen = false
let dialogResolve: ((ok: boolean) => void) | null = null
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((fn) => fn())

export const subscribeAccessCode = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const isAccessDialogOpen = () => dialogOpen

/** The header to add to an API request. Empty when no code was entered. */
export function accessHeaders(): Record<string, string> {
  return code ? { [HEADER]: code } : {}
}

/** Forgets the code, for example after the backend rejected it. The next credit-spending action asks again. */
export function forgetAccessCode() {
  code = null
}

async function backendRequiresCode(): Promise<boolean> {
  try {
    const res = await fetch('/api/health')
    if (!res.ok) return false
    const body = (await res.json()) as { accessCodeRequired?: unknown }
    return body.accessCodeRequired === true
  } catch {
    // The backend is unreachable. The action itself will show that error.
    return false
  }
}

/**
 * Call before an action that spends credits. Resolves true when the action may go ahead: no code is needed, or one is already
 * accepted, or the user just entered a good one. Resolves false if the user cancels the dialog.
 */
export async function ensureAccessCode(): Promise<boolean> {
  if (code) return true
  required ??= await backendRequiresCode()
  if (!required) return true
  if (dialogResolve) dialogResolve(false)
  dialogOpen = true
  notify()
  return new Promise<boolean>((resolve) => {
    dialogResolve = resolve
  })
}

function closeDialog(ok: boolean) {
  dialogOpen = false
  const resolve = dialogResolve
  dialogResolve = null
  notify()
  resolve?.(ok)
}

export type CodeCheck = { ok: true } | { ok: false; message: string }

/** Checks a typed code against /api/preflight, which spends no credits. A good code is kept in memory and the dialog closes. */
export async function submitAccessCode(candidate: string): Promise<CodeCheck> {
  const typed = candidate.trim()
  if (!typed) return { ok: false, message: 'Type the access code first.' }
  let res: Response
  try {
    res = await fetch('/api/preflight', { headers: { [HEADER]: typed } })
  } catch {
    return { ok: false, message: 'Cannot reach the backend, so the code could not be checked.' }
  }
  if (res.ok) {
    code = typed
    required = true
    closeDialog(true)
    return { ok: true }
  }
  try {
    const body = (await res.json()) as { error?: { message?: string } }
    if (body.error?.message) return { ok: false, message: body.error.message }
  } catch {
    // fall through
  }
  return { ok: false, message: `The code could not be checked (HTTP ${res.status}).` }
}

export const cancelAccessCode = () => closeDialog(false)
