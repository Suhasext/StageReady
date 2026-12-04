import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { loadPdfjs, type PdfResult } from '../setup/pdf'
import { Btn } from '../shared/Btn'
import { playPaperFlip } from '../shared/sound'

type DocState = { status: 'loading' } | { status: 'ready'; doc: PDFDocumentProxy } | { status: 'error' }

/** Shown in place of a drawn page. The extracted text is the only content of a fixture slide. */
function SlideText({ text }: { text: string }) {
  return <p className="card tilt-none whitespace-pre-wrap text-lg">{text || '(This slide has no extractable text.)'}</p>
}

/**
 * Draws the presenter's own PDF pages with PDF.js, one at a time, with Previous and Next.
 * The PDF stays in memory: it is read from the File held in React state and is never uploaded or stored.
 * Without a File (the synthetic fixture slides) or when a page cannot be drawn, the slide text is shown and the page says so.
 */
export function SlideViewer({ pdf, index, onIndexChange }: { pdf: PdfResult; index: number; onIndexChange: (index: number) => void }) {
  const pageCount = pdf.pageCount
  const file = pdf.file
  const [docState, setDocState] = useState<DocState>({ status: 'loading' })
  const [renderFailed, setRenderFailed] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // Open the document. PDF.js is the same loader the Setup page uses.
  useEffect(() => {
    if (!file) return
    let cancelled = false
    let task: { destroy: () => Promise<void> } | null = null
    void (async () => {
      try {
        const pdfjs = await loadPdfjs()
        const data = new Uint8Array(await file.arrayBuffer())
        const loading = pdfjs.getDocument({ data })
        task = loading
        const doc = await loading.promise
        if (!cancelled) setDocState({ status: 'ready', doc })
      } catch {
        if (!cancelled) setDocState({ status: 'error' })
      }
    })()
    return () => {
      cancelled = true
      void task?.destroy()
    }
  }, [file])

  // Track the width available for the slide so it fits the page.
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => setWidth(Math.floor(entries[0]?.contentRect.width ?? 0)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Draw the current page. A newer draw cancels the older one.
  const doc = docState.status === 'ready' ? docState.doc : null
  useEffect(() => {
    const canvas = canvasRef.current
    if (!doc || !canvas || width === 0) return
    let cancelled = false
    let task: RenderTask | null = null
    void (async () => {
      try {
        const page = await doc.getPage(index + 1)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const ratio = window.devicePixelRatio || 1
        // Fit the slide to the available width and to the window height, so the whole slide and the controls stay visible.
        const maxHeight = Math.max(320, window.innerHeight - 300)
        const cssScale = Math.min(width / base.width, maxHeight / base.height)
        const viewport = page.getViewport({ scale: cssScale * ratio })
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        canvas.style.width = `${Math.floor(viewport.width / ratio)}px`
        canvas.style.height = `${Math.floor(viewport.height / ratio)}px`
        task = page.render({ canvas, viewport })
        await task.promise
        if (!cancelled) setRenderFailed(null)
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'RenderingCancelledException')) return
        setRenderFailed(index)
      }
    })()
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, index, width])

  const go = (delta: number) => {
    const next = Math.min(pageCount - 1, Math.max(0, index + delta))
    if (next !== index) {
      playPaperFlip()
      onIndexChange(next)
    }
  }

  // Arrow keys move through the slides, unless the user is typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      const next = e.key === 'ArrowRight' ? Math.min(pageCount - 1, index + 1) : e.key === 'ArrowLeft' ? Math.max(0, index - 1) : index
      if (next !== index) {
        playPaperFlip()
        onIndexChange(next)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pageCount, index, onIndexChange])

  const slide = pdf.slides[index]
  const textOnly = file === null
  const drawFailed = docState.status === 'error' || renderFailed === index
  const showText = textOnly || drawFailed

  return (
    <section aria-label="Slides" className="space-y-4">
      <div ref={frameRef} className="w-full">
        {showText ? (
          <SlideText text={slide?.text ?? ''} />
        ) : (
          <div className="card tilt-none relative mx-auto w-fit max-w-full overflow-hidden !p-2">
            <canvas ref={canvasRef} aria-label={`Slide ${index + 1} of ${pageCount}`} className="block max-w-full" />
            {docState.status === 'loading' && <p className="t-pencil p-6">Loading your slides…</p>}
          </div>
        )}
      </div>

      {textOnly && (
        <p role="status" data-tone="fixture" className="callout">
          The synthetic sample slides have no rendered pages, because there is no PDF behind them. The slide text is shown instead.
        </p>
      )}
      {drawFailed && !textOnly && (
        <p role="alert" data-tone="error" className="callout">
          {docState.status === 'error'
            ? 'Your PDF could not be drawn in the browser. The slide text is shown instead. You can go back and use Silent mode, or try the file again.'
            : `Slide ${index + 1} could not be drawn. Its text is shown instead. You can go back and use Silent mode, or try the file again.`}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <Btn variant="plain" quiet onClick={() => go(-1)} disabled={index === 0} aria-label="Previous slide">
          <span aria-hidden="true">←</span> Previous
        </Btn>
        <p aria-live="polite" className="hand text-2xl">
          Slide {index + 1} of {pageCount}
        </p>
        <Btn variant="plain" quiet onClick={() => go(1)} disabled={index >= pageCount - 1} aria-label="Next slide">
          Next <span aria-hidden="true">→</span>
        </Btn>
      </div>
    </section>
  )
}