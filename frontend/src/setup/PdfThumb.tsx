import { useEffect, useRef, useState } from 'react'
import { loadPdfjs, type PdfResult } from './pdf'

/**
 * A small picture of the first PDF page for the Setup preview card. It draws from the File already in memory.
 * With no File (the sample deck) or if drawing fails, it shows the first slide's text instead.
 */
export function PdfThumb({ pdf }: { pdf: PdfResult }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const file = pdf.file

  useEffect(() => {
    const canvas = canvasRef.current
    if (!file || !canvas) return
    let cancelled = false
    let task: { destroy: () => Promise<void> } | null = null
    void (async () => {
      try {
        const pdfjs = await loadPdfjs()
        const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
        task = loading
        const doc = await loading.promise
        const page = await doc.getPage(1)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const scale = 220 / base.width
        const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) })
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        canvas.style.width = `${Math.floor(viewport.width / (window.devicePixelRatio || 1))}px`
        await page.render({ canvas, viewport }).promise
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      void task?.destroy()
    }
  }, [file])

  if (!file || failed) {
    return (
      <p className="w-[220px] max-w-full whitespace-pre-wrap rounded border border-[var(--ink)] bg-[var(--paper)] p-3 text-xs text-[var(--pencil)]" style={{ minHeight: '8rem' }}>
        {pdf.slides[0]?.text.slice(0, 160) || '(No preview available.)'}
      </p>
    )
  }
  return <canvas ref={canvasRef} aria-label="Preview of the first page" className="block max-w-full border border-[var(--ink)] bg-[var(--note)]" />
}

