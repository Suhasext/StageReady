import { useEffect, useState } from 'react'
import { getElevenLabsCredits, getPreflight, type Credits, type Preflight } from '../report/api'

type Check = { status: 'checking' } | { status: 'ok'; preflight: Preflight } | { status: 'down'; message: string }
type CreditCheck = { status: 'idle' } | { status: 'loading' } | { status: 'ok'; credits: Credits } | { status: 'error'; message: string }

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.')

function Item({ ok, label, missing }: { ok: boolean; label: string; missing: string[] }) {
  return (
    <span className={ok ? 'text-green-800' : 'text-red-700'}>
      {label}: {ok ? 'ready' : `missing ${missing.join(' and ')}`}
    </span>
  )
}

/** Shows which backend configuration is present. The automatic check makes no outside call; the credit check only runs on a click. */
export function PreflightStatus({ fixtureMode }: { fixtureMode: boolean }) {
  const [check, setCheck] = useState<Check>({ status: 'checking' })
  const [credits, setCredits] = useState<CreditCheck>({ status: 'idle' })

  const load = () =>
    getPreflight()
      .then((preflight) => setCheck({ status: 'ok', preflight }))
      .catch((err: unknown) => setCheck({ status: 'down', message: message(err) }))

  useEffect(() => {
    void load()
  }, [])

  const recheck = () => {
    setCheck({ status: 'checking' })
    void load()
  }

  const checkCredits = () => {
    setCredits({ status: 'loading' })
    getElevenLabsCredits()
      .then((c) => setCredits({ status: 'ok', credits: c }))
      .catch((err: unknown) => setCredits({ status: 'error', message: message(err) }))
  }

  if (check.status === 'checking') return <p className="text-sm text-slate-500">Checking the backend…</p>

  if (check.status === 'down') {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">
        <span>Backend not reachable. Start it with npm run dev in /backend.</span>
        <button type="button" onClick={recheck} className="underline">
          Check again
        </button>
      </p>
    )
  }

  const { env, ready } = check.preflight
  return (
    <div className="space-y-1 rounded border border-slate-200 bg-white p-2 text-sm">
      <p className="flex flex-wrap gap-x-3 gap-y-1">
        <span className="text-green-800">Backend: connected</span>
        <Item ok={ready.transcription} label="Transcription" missing={['ELEVENLABS_API_KEY']} />
        <Item
          ok={ready.voiceQa}
          label="Voice Q&A"
          missing={[!env.ELEVENLABS_API_KEY && 'ELEVENLABS_API_KEY', !env.ELEVENLABS_AGENT_ID && 'ELEVENLABS_AGENT_ID'].filter((x): x is string => Boolean(x))}
        />
        <Item ok={ready.report} label="Report" missing={['GEMINI_API_KEY']} />
        <button type="button" onClick={recheck} className="text-slate-500 underline">
          Recheck
        </button>
      </p>
      {fixtureMode && <p className="text-purple-800">Fixture mode needs none of these keys.</p>}
      {env.ELEVENLABS_API_KEY && (
        <p className="text-slate-600">
          {credits.status === 'idle' && (
            <button type="button" onClick={checkCredits} className="underline">
              Check ElevenLabs credits
            </button>
          )}
          {credits.status === 'loading' && 'Checking ElevenLabs credits…'}
          {credits.status === 'ok' &&
            (credits.credits.remaining !== null && credits.credits.limit !== null
              ? `ElevenLabs credits: ${credits.credits.remaining.toLocaleString()} of ${credits.credits.limit.toLocaleString()} left${credits.credits.tier ? ` (${credits.credits.tier} plan)` : ''}${credits.credits.resetsAt ? `, resets ${new Date(credits.credits.resetsAt).toLocaleDateString()}` : ''}.`
              : 'ElevenLabs did not report a credit balance. Check the dashboard.')}
          {credits.status === 'error' && <span className="text-red-700">{credits.message}</span>}
        </p>
      )}
    </div>
  )
}
