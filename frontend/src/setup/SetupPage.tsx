import { useRef, useState } from 'react'
import { DEFAULT_PRESENTATION_MODE, type PresentationMode } from '../coaching/coachingConfig'
import { FIXTURE_BACKGROUND, FIXTURE_FILE_NAME, FIXTURE_SLIDES } from '../fixtures'
import { MIN_PAGE_CHARS, PdfError, extractPdf, type PdfResult } from './pdf'
import { PERSONA_CARDS, type Persona } from './personas'
import { PreflightStatus } from './PreflightStatus'

/** The synthetic fixture slides in the same shape a real PDF extraction produces. */
function fixturePdfResult(): PdfResult {
  return {
    fileName: FIXTURE_FILE_NAME,
    file: null,
    pageCount: FIXTURE_SLIDES.length,
    slides: FIXTURE_SLIDES,
    emptyPages: [],
    sparsePages: FIXTURE_SLIDES.filter((s) => s.text.length > 0 && s.text.length < MIN_PAGE_CHARS).map((s) => s.page),
    totalChars: FIXTURE_SLIDES.reduce((n, s) => n + s.text.length, 0),
  }
}

export interface SetupData {
  pdf: PdfResult
  background: string
  persona: Persona
  /** Silent (default) or Live coaching. Held in memory only. */
  mode: PresentationMode
}

const MODE_CARDS: { id: PresentationMode; name: string; description: string }[] = [
  {
    id: 'silent',
    name: 'Silent',
    description: 'The AI audience stays silent while you present. You record your talk, then face the spoken Q&A.',
  },
  {
    id: 'coaching',
    name: 'Live coaching',
    description: 'You present by moving through your own slides, and the AI audience gives short spoken feedback on pace, jargon and clarity.',
  },
]

const BACKGROUND_PLACEHOLDER =
  "Tell us a little about yourself, your familiarity with this topic, and what this presentation is about. For example, whether you're a student presenting a college project or a founder pitching an idea."

/** Matches the backend limit on the background field in /api/agent/session. */
const BACKGROUND_MAX = 2000

interface UploadError {
  message: string
  emptyPages: number[]
  sparsePages: number[]
}

const pageList = (pages: number[]) => pages.join(', ')

export function SetupPage({
  initial,
  onStart,
  fixtureMode,
}: {
  initial: SetupData | null
  onStart: (data: SetupData) => void
  fixtureMode: boolean
}) {
  const [pdf, setPdf] = useState<PdfResult | null>(initial?.pdf ?? null)
  const [extracting, setExtracting] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<UploadError | null>(null)
  const [background, setBackground] = useState(initial?.background ?? '')
  const [persona, setPersona] = useState<Persona | null>(initial?.persona ?? null)
  const [mode, setMode] = useState<PresentationMode>(initial?.mode ?? DEFAULT_PRESENTATION_MODE)
  const inputRef = useRef<HTMLInputElement>(null)
  const latestFile = useRef(0)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const id = ++latestFile.current
    setPdf(null)
    setUploadError(null)
    setExtracting(file.name)
    try {
      const result = await extractPdf(file)
      if (id === latestFile.current) setPdf(result)
    } catch (err) {
      if (id !== latestFile.current) return
      setUploadError(
        err instanceof PdfError
          ? { message: err.message, emptyPages: err.emptyPages, sparsePages: err.sparsePages }
          : { message: 'The PDF could not be read. Try a different file.', emptyPages: [], sparsePages: [] },
      )
    } finally {
      if (id === latestFile.current) setExtracting(null)
    }
  }

  const removeFile = () => {
    latestFile.current += 1
    setPdf(null)
    setUploadError(null)
    setExtracting(null)
  }

  const loadFixtureSlides = () => {
    latestFile.current += 1
    setUploadError(null)
    setExtracting(null)
    setPdf(fixturePdfResult())
    if (!background) setBackground(FIXTURE_BACKGROUND)
  }

  const canStart = pdf !== null && persona !== null && extracting === null

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header>
        <h1 className="text-3xl font-bold text-slate-900">StageReady</h1>
        <p className="text-slate-600">Practise your presentation, then answer questions from an AI audience.</p>
      </header>

      <PreflightStatus fixtureMode={fixtureMode} />

      <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-800">1. Upload your slides (PDF)</h2>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          tabIndex={-1}
          aria-label="Upload a PDF"
          onChange={(e) => {
            void onFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        {!pdf && !extracting && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full rounded-lg border-2 border-dashed border-slate-300 p-6 text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
          >
            Choose a PDF file
          </button>
        )}

        {fixtureMode && !extracting && (
          <button
            type="button"
            onClick={loadFixtureSlides}
            className="rounded border border-purple-400 bg-purple-50 px-3 py-1 text-sm text-purple-900 hover:bg-purple-100"
          >
            Use the synthetic sample slides (fixture)
          </button>
        )}

        {extracting && <p className="rounded bg-amber-50 p-3 text-amber-900">Reading text from “{extracting}”…</p>}

        {uploadError && (
          <div role="alert" className="space-y-1 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p>{uploadError.message}</p>
            {uploadError.emptyPages.length > 0 && <p>Pages with no text: {pageList(uploadError.emptyPages)}.</p>}
            {uploadError.sparsePages.length > 0 && (
              <p>
                Pages with fewer than {MIN_PAGE_CHARS} characters: {pageList(uploadError.sparsePages)}.
              </p>
            )}
          </div>
        )}

        {pdf && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-100 p-3">
              <div>
                <p className="font-medium text-slate-900">{pdf.fileName}</p>
                <p className="text-sm text-slate-600">
                  {pdf.pageCount} {pdf.pageCount === 1 ? 'page' : 'pages'}, {pdf.totalChars.toLocaleString()} characters of text
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => inputRef.current?.click()} className="rounded border border-slate-400 px-3 py-1 text-sm hover:bg-white">
                  Replace
                </button>
                <button type="button" onClick={removeFile} className="rounded border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50">
                  Remove
                </button>
              </div>
            </div>
            {(pdf.emptyPages.length > 0 || pdf.sparsePages.length > 0) && (
              <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <p>Some pages have little or no readable text, so the AI audience will not see their content (images are not read).</p>
                {pdf.emptyPages.length > 0 && <p>Pages with no text: {pageList(pdf.emptyPages)}.</p>}
                {pdf.sparsePages.length > 0 && (
                  <p>
                    Pages with fewer than {MIN_PAGE_CHARS} characters: {pageList(pdf.sparsePages)}.
                  </p>
                )}
              </div>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-600">Show extracted text</summary>
              <ol className="mt-2 max-h-64 space-y-2 overflow-auto rounded bg-slate-50 p-2">
                {pdf.slides.map((s) => (
                  <li key={s.page}>
                    <p className="font-semibold">Page {s.page}</p>
                    <p className="whitespace-pre-wrap text-slate-700">{s.text || '(no text)'}</p>
                  </li>
                ))}
              </ol>
            </details>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-lg border border-slate-300 bg-white p-4">
        <label htmlFor="background" className="block text-lg font-semibold text-slate-800">
          2. About you and your presentation <span className="text-sm font-normal text-slate-500">(optional)</span>
        </label>
        <textarea
          id="background"
          rows={4}
          maxLength={BACKGROUND_MAX}
          value={background}
          onChange={(e) => setBackground(e.target.value)}
          placeholder={BACKGROUND_PLACEHOLDER}
          className="w-full rounded border border-slate-300 p-2"
        />
        <p className="text-right text-xs text-slate-500">
          {background.length} / {BACKGROUND_MAX}
        </p>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-800">3. Choose your audience</h2>
        <div role="radiogroup" aria-label="Audience persona" className="grid gap-3 sm:grid-cols-2">
          {PERSONA_CARDS.map((p) => {
            const selected = persona === p.id
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setPersona(p.id)}
                className={`rounded-lg border-2 p-3 text-left ${selected ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-slate-400'}`}
              >
                <p className="font-semibold text-slate-900">{p.name}</p>
                <p className="text-sm text-slate-700">{p.focus}</p>
                <p className="mt-1 text-xs text-slate-500">{p.asks}</p>
              </button>
            )
          })}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-300 bg-white p-4">
        <h2 className="text-lg font-semibold text-slate-800">4. Choose a mode</h2>
        <div role="radiogroup" aria-label="Presentation mode" className="grid gap-3 sm:grid-cols-2">
          {MODE_CARDS.map((m) => {
            const selected = mode === m.id
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setMode(m.id)}
                className={`rounded-lg border-2 p-3 text-left ${selected ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-slate-400'}`}
              >
                <p className="font-semibold text-slate-900">
                  {m.name}
                  {m.id === DEFAULT_PRESENTATION_MODE && <span className="ml-2 text-xs font-normal text-slate-500">(default)</span>}
                </p>
                <p className="text-sm text-slate-700">{m.description}</p>
              </button>
            )
          })}
        </div>
        {mode === 'coaching' && (
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
            Live coaching is being built in steps. Right now it shows your slides with Next and Previous only. It does not record, listen or give feedback yet.
          </p>
        )}
      </section>

      <div className="space-y-1">
        <button
          type="button"
          disabled={!canStart}
          onClick={() => {
            if (pdf && persona) onStart({ pdf, background: background.trim(), persona, mode })
          }}
          className="w-full rounded-lg bg-indigo-600 px-4 py-3 text-lg font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Start Presentation
        </button>
        {!canStart && (
          <p className="text-center text-sm text-slate-500">
            {extracting ? 'Wait for the PDF to finish loading.' : !pdf && !persona ? 'Upload a PDF and choose an audience to continue.' : !pdf ? 'Upload a readable PDF to continue.' : 'Choose an audience to continue.'}
          </p>
        )}
      </div>
    </main>
  )
}
