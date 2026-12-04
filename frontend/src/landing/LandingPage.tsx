import { useRef, useState } from 'react'
import { PERSONA_CARDS, type Persona } from '../setup/personas'
import { Btn } from '../shared/Btn'
import { tapCard } from '../shared/tactile'
import { Waveform } from '../shared/Waveform'
import { SAMPLE_QUESTIONS } from './sampleQuestions'

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)

const FEATURES: { title: string; body: string; tilt: string; offset: string }[] = [
  {
    title: 'Silent or Live coaching',
    body: 'Present in silence while the audience listens, or step through your slides and get a short spoken note on pace, jargon and clarity.',
    tilt: '-0.6deg',
    offset: 'lg:mt-0',
  },
  {
    title: 'Spoken Q&A',
    body: 'An AI audience member asks questions out loud, grounded in your slides and what you actually said. You answer by voice.',
    tilt: '0.5deg',
    offset: 'lg:mt-10',
  },
  {
    title: 'Diagnostic reports',
    body: 'A scorecard for content, clarity, audience readiness and Q&A, with quotes from your own talk and concrete things to fix.',
    tilt: '-0.4deg',
    offset: 'lg:mt-4',
  },
]

function AudiencePreview() {
  const [persona, setPersona] = useState<Persona>('professor')
  const card = PERSONA_CARDS.find((p) => p.id === persona)
  return (
    <section className="card alt space-y-4" aria-label="AI audience preview" style={{ ['--tilt' as string]: '0.6deg' }}>
      <div>
        <p className="eyebrow">Meet your audience</p>
        <h2 className="text-3xl">Tap a persona</h2>
      </div>

      <div role="group" aria-label="Preview persona" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PERSONA_CARDS.map((p) => (
          <button key={p.id} type="button" aria-pressed={persona === p.id} onClick={(e) => {
              tapCard(e.currentTarget)
              setPersona(p.id)
            }} className="choice !p-2 text-center">
            <span className="choice-title !text-xl">{p.name}</span>
          </button>
        ))}
      </div>

      {card && (
        <div key={persona} className="space-y-3" aria-live="polite">
          <p className="text-sm">
            <b>{card.name}</b> <span className="t-pencil">· {card.focus}</span>
          </p>
          <Waveform active label={`Animated waveform for the ${card.name} asking a question`} />
          <ul className="space-y-2">
            {SAMPLE_QUESTIONS[persona].map((q) => (
              <li key={q} className="sticky !p-3">
                <p className="note-text">“{q}”</p>
              </li>
            ))}
          </ul>
          <p className="t-pencil text-xs">Sample questions. Real ones come from your slides and what you say.</p>
        </div>
      )}
    </section>
  )
}

export function LandingPage({ onUpload, onSample }: { onUpload: (file: File) => void; onSample: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const take = (file: File | undefined) => {
    if (!file) return
    if (!isPdf(file)) {
      setError('That file is not a PDF. Export your slides as a PDF and try again.')
      return
    }
    setError(null)
    onUpload(file)
  }

  return (
    <main className="page space-y-20">
      <section className="grid gap-10 lg:grid-cols-2 lg:items-center" aria-label="Welcome">
        <div className="space-y-6">
          <p className="eyebrow">A rehearsal notebook for your next talk</p>
          <h1>
            Rehearse the talk. <span className="scribble-underline">Survive the questions.</span>
          </h1>
          <p className="t-pencil max-w-xl text-lg">
            Upload your slides, pick an audience, and present. Then answer spoken questions from an AI who has read your deck, and get a report on what to fix.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-label="Upload a PDF"
            onChange={(e) => {
              take(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="dropzone"
            data-over={over}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              take(e.dataTransfer.files[0])
            }}
          >
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <path d="M10 5 H25 L31 11 V35 H10 Z" fill="#FFF9DB" stroke="#1A1A1A" strokeWidth="2" strokeLinejoin="round" />
              <path d="M25 5 V11 H31" stroke="#1A1A1A" strokeWidth="2" strokeLinejoin="round" />
              <path d="M16 24 H25 M16 29 H22" stroke="#8B4513" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span className="hand text-3xl">Drop your slides here</span>
            <span className="t-pencil text-sm">PDF only. Or click to choose a file.</span>
          </button>
          {error && (
            <p role="alert" data-tone="error" className="callout">
              {error}
            </p>
          )}
        </div>

        <AudiencePreview />
      </section>

      <section className="space-y-8" aria-label="What you get">
        <h2 className="text-center text-4xl">What happens in a rehearsal</h2>
        <div className="grid gap-8 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <article key={f.title} className={`card ${i % 2 === 1 ? 'alt' : ''} space-y-2 ${f.offset}`} style={{ ['--tilt' as string]: f.tilt }}>
              <p className="eyebrow">{i + 1}.</p>
              <h3 className="hand text-2xl font-normal">{f.title}</h3>
              <p className="t-pencil">{f.body}</p>
            </article>
          ))}
        </div>
        <div className="flex flex-col items-center gap-2 pt-4">
          <Btn size="lg" onClick={onSample}>
            Try with Sample Deck
          </Btn>
          <p className="t-pencil text-sm">Loads a short synthetic deck. No upload needed.</p>
        </div>
      </section>
    </main>
  )
}
