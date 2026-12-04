import { useEffect, useRef, useState } from 'react'
import { DEFAULT_PRESENTATION_MODE, type PresentationMode } from '../coaching/coachingConfig'
import { Btn } from '../shared/Btn'
import { displayTitle } from '../shared/displayTitle'
import { playPaperFlip } from '../shared/sound'
import { tapCard } from '../shared/tactile'
import { MIN_PAGE_CHARS, PdfError, extractPdf, type PdfResult } from './pdf'
import type { SetupDraft } from './draft'
import { PdfThumb } from './PdfThumb'
import { PERSONA_CARDS, type Persona } from './personas'
import { SAMPLE_DECK_BACKGROUND, sampleDeckPdf, type SetupIntake } from './sampleDeck'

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
  draft,
  onDraft,
  intake,
  onIntakeUsed,
  hasProgress,
  onStart,
  onBack,
  fixtureMode,
}: {
  draft: SetupDraft
  /** Merges a change into the draft. Changing the PDF also ends any session built on the old one (App does that). */
  onDraft: (patch: Partial<SetupDraft>) => void
  /** A PDF chosen on the landing page. It is read once, then `onIntakeUsed` is called so it is not read again. */
  intake?: SetupIntake | null
  onIntakeUsed: () => void
  /** A presentation transcript already exists, so Start Presentation would replace it. */
  hasProgress: boolean
  onStart: (data: SetupData) => void
  onBack: () => void
  fixtureMode: boolean
}) {
  const { pdf, background, persona, mode } = draft
  const [extracting, setExtracting] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<UploadError | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const latestFile = useRef(0)
  const intakeHandled = useRef(false)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const id = ++latestFile.current
    onDraft({ pdf: null })
    setUploadError(null)
    setExtracting(file.name)
    try {
      const result = await extractPdf(file)
      if (id === latestFile.current) onDraft({ pdf: result })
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

  // A PDF dropped on the landing page is read here, once.
  useEffect(() => {
    if (intakeHandled.current || intake?.kind !== 'file') return
    intakeHandled.current = true
    onIntakeUsed()
    void onFile(intake.file)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const removeFile = () => {
    latestFile.current += 1
    onDraft({ pdf: null })
    setUploadError(null)
    setExtracting(null)
  }

  const loadSampleDeck = () => {
    latestFile.current += 1
    setUploadError(null)
    setExtracting(null)
    onDraft({ pdf: sampleDeckPdf(), ...(background ? {} : { background: SAMPLE_DECK_BACKGROUND }) })
  }

  const canStart = pdf !== null && persona !== null && extracting === null

  return (
    <main className="page space-y-8">
      <header className="space-y-2">
        <Btn variant="plain" size="sm" onClick={onBack}>
          ← Back to Home
        </Btn>
        <p className="eyebrow">Set the stage</p>
        <h1>Set up your rehearsal</h1>
        <p className="t-pencil max-w-2xl">Add your slides, tell the audience who you are, and pick who is sitting in the room.</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
        {/* ---------- left: the desk ---------- */}
        <div className="stack space-y-8">
          <section className="card space-y-3" aria-label="Your slides">
            <h2>Your slides</h2>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="sr-only"
              tabIndex={-1}
              aria-label="Upload a PDF"
              onChange={(e) => {
                if (e.target.files?.[0]) playPaperFlip()
                void onFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />

            {!pdf && !extracting && (
              <>
                <button
                  type="button"
                  className="dropzone"
                  data-over={dragOver}
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragOver(true)
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragOver(false)
                    if (e.dataTransfer.files[0]) playPaperFlip()
                    void onFile(e.dataTransfer.files[0])
                  }}
                >
                  <span className="hand text-3xl">Drop your PDF here</span>
                  <span className="t-pencil text-sm">or click to choose a file</span>
                </button>
                <Btn variant="plain" size="sm" onClick={loadSampleDeck}>
                  Use the sample deck instead
                </Btn>
              </>
            )}

            {extracting && (
              <p role="status" className="callout">
                Reading text from “{extracting}”…
              </p>
            )}

            {uploadError && (
              <div role="alert" data-tone="error" className="callout space-y-1">
                <p>
                  <b>Could not read the PDF.</b> {uploadError.message}
                </p>
                {uploadError.emptyPages.length > 0 && <p>Pages with no text: {pageList(uploadError.emptyPages)}.</p>}
                {uploadError.sparsePages.length > 0 && (
                  <p>
                    Pages with fewer than {MIN_PAGE_CHARS} characters: {pageList(uploadError.sparsePages)}.
                  </p>
                )}
                <Btn variant="plain" size="sm" onClick={() => inputRef.current?.click()}>
                  Choose another file
                </Btn>
              </div>
            )}

            {pdf && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-start gap-4">
                  <PdfThumb pdf={pdf} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="hand break-words text-2xl leading-tight">{displayTitle(pdf.fileName)}</p>
                    <p className="t-pencil text-sm">
                      {pdf.pageCount} {pdf.pageCount === 1 ? 'page' : 'pages'}, {pdf.totalChars.toLocaleString()} characters of text
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Btn variant="plain" size="sm" onClick={() => inputRef.current?.click()}>
                        Replace
                      </Btn>
                      <Btn variant="plain" size="sm" onClick={removeFile}>
                        Remove
                      </Btn>
                    </div>
                  </div>
                </div>
                {(pdf.emptyPages.length > 0 || pdf.sparsePages.length > 0) && (
                  <div role="status" className="callout space-y-1">
                    <p>
                      <b>Heads up.</b> Some pages have little or no readable text, so the AI audience will not see their content (images are not read).
                    </p>
                    {pdf.emptyPages.length > 0 && <p>Pages with no text: {pageList(pdf.emptyPages)}.</p>}
                    {pdf.sparsePages.length > 0 && (
                      <p>
                        Pages with fewer than {MIN_PAGE_CHARS} characters: {pageList(pdf.sparsePages)}.
                      </p>
                    )}
                  </div>
                )}
                <details className="text-sm">
                  <summary className="t-rust cursor-pointer font-semibold">Show extracted text</summary>
                  <ol className="mt-2 max-h-64 space-y-2 overflow-auto rounded border border-[var(--ink)] bg-[var(--paper)] p-3">
                    {pdf.slides.map((s) => (
                      <li key={s.page}>
                        <p className="font-semibold">Page {s.page}</p>
                        <p className="t-pencil whitespace-pre-wrap">{s.text || '(no text)'}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              </div>
            )}
          </section>

          <section className="card space-y-2">
            <label htmlFor="background" className="block">
              <span className="hand block text-3xl leading-tight">About you and your presentation</span>
              <span className="t-pencil text-sm">Optional, but it helps the audience ask better questions.</span>
            </label>
            <textarea
              id="background"
              rows={7}
              maxLength={BACKGROUND_MAX}
              value={background}
              onChange={(e) => onDraft({ background: e.target.value })}
              placeholder={BACKGROUND_PLACEHOLDER}
              className="field ruled"
            />
            <p className="t-pencil text-right text-xs">
              {background.length} / {BACKGROUND_MAX}
            </p>
          </section>
        </div>

        {/* ---------- right: the audience and the mode ---------- */}
        <div className="stack space-y-8">
          <section className="card space-y-3">
            <h2>Audience persona</h2>
            <div role="radiogroup" aria-label="Audience persona" className="grid gap-4 sm:grid-cols-2">
              {PERSONA_CARDS.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={persona === p.id} onClick={(e) => {
                    tapCard(e.currentTarget)
                    onDraft({ persona: p.id })
                  }} className="choice">
                  <span className="choice-title">{p.name}</span>
                  <span className="choice-body">{p.focus}</span>
                  <span className="choice-meta">{p.asks}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card space-y-3">
            <h2>How do you want to present?</h2>
            <div role="radiogroup" aria-label="Presentation mode" className="grid gap-4 sm:grid-cols-2">
              {MODE_CARDS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={(e) => {
                    tapCard(e.currentTarget)
                    onDraft({ mode: m.id })
                  }} className="choice">
                  <span className="choice-title">
                    {m.name}
                    {m.id === DEFAULT_PRESENTATION_MODE && <span className="t-pencil ml-2 font-[var(--font-body)] text-xs">(default)</span>}
                  </span>
                  <span className="choice-body">{m.description}</span>
                </button>
              ))}
            </div>
            {mode === 'coaching' && (
              <p className="callout">
                Live coaching uses your microphone and the coach speaks aloud, so it spends ElevenLabs and Gemini credits. Headphones help. Turn on Fixture mode in
                Dev / Lab to try it without credits.
              </p>
            )}
            {fixtureMode && (
              <p data-tone="fixture" className="callout">
                Fixture mode is on: no microphone or outside service will be used.
              </p>
            )}
          </section>

          <div className="space-y-2">
            {hasProgress && (
              <p role="status" className="callout">
                You already have a rehearsal in progress. Start Presentation begins a new one and replaces its transcript and report. To go back to it, use the Stage step at the top.
              </p>
            )}
            <Btn
              size="lg"
              disabled={!canStart}
              className="w-full"
              onClick={() => {
                if (pdf && persona) onStart({ pdf, background: background.trim(), persona, mode })
              }}
            >
              Start Presentation
            </Btn>
            {!canStart && (
              <p className="t-pencil text-center text-sm">
                {extracting
                  ? 'Wait for the PDF to finish loading.'
                  : !pdf && !persona
                    ? 'Upload a PDF and choose an audience to continue.'
                    : !pdf
                      ? 'Upload a readable PDF to continue.'
                      : 'Choose an audience to continue.'}
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  )
}
