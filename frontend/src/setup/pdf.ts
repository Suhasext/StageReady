export interface Slide {
  page: number
  text: string
}

export interface PdfResult {
  fileName: string
  /** The uploaded file, kept in memory only so the slide viewer can render it. Null for the synthetic fixture slides. */
  file: File | null
  pageCount: number
  slides: Slide[]
  /** Pages with no extractable text at all. */
  emptyPages: number[]
  /** Pages with some text, but fewer than MIN_PAGE_CHARS characters. */
  sparsePages: number[]
  totalChars: number
}

/** A page counts as unreadable when it has fewer than this many characters of extracted text. */
export const MIN_PAGE_CHARS = 50

export class PdfError extends Error {
  /** Pages with no extractable text, so the UI can name them. Empty when not relevant. */
  readonly emptyPages: number[]
  readonly sparsePages: number[]

  constructor(message: string, emptyPages: number[] = [], sparsePages: number[] = []) {
    super(message)
    this.emptyPages = emptyPages
    this.sparsePages = sparsePages
  }
}

function isPdfFile(file: File): boolean {
  const nameOk = file.name.toLowerCase().endsWith('.pdf')
  // Some systems report an empty MIME type, so only reject a type that is set and wrong.
  const typeOk = file.type === '' || file.type === 'application/pdf'
  return nameOk && typeOk
}

/** Collapses whitespace inside each line and drops blank lines. */
function cleanText(raw: string): string {
  return raw
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
}

/** Loads PDF.js and its worker on demand, so PDF.js is not in the initial bundle. Shared by text extraction and the slide viewer. */
export async function loadPdfjs() {
  const [pdfjs, { default: workerUrl }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  return pdfjs
}

/** Extracts the text of each page in the browser with PDF.js. Throws PdfError with a user-facing message. */
export async function extractPdf(file: File): Promise<PdfResult> {
  if (!isPdfFile(file)) throw new PdfError(`"${file.name}" is not a PDF. Upload a .pdf file.`)
  if (file.size === 0) throw new PdfError('The file is empty.')

  const pdfjs = await loadPdfjs()

  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({ data })
  try {
    let doc
    try {
      doc = await task.promise
    } catch (err) {
      if (err instanceof pdfjs.PasswordException) {
        throw new PdfError('This PDF is password-protected. Remove the password and upload it again.')
      }
      if (err instanceof pdfjs.InvalidPDFException) {
        throw new PdfError('This file is not a valid PDF, or it is damaged. Export the deck to PDF again and retry.')
      }
      throw new PdfError('The PDF could not be opened.')
    }

    if (doc.numPages === 0) throw new PdfError('The PDF has no pages.')

    const slides: Slide[] = []
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      let raw = ''
      for (const item of content.items) {
        if ('str' in item) raw += item.str + (item.hasEOL ? '\n' : '')
      }
      slides.push({ page: n, text: cleanText(raw) })
      page.cleanup()
    }

    const emptyPages = slides.filter((s) => s.text.length === 0).map((s) => s.page)
    const sparsePages = slides.filter((s) => s.text.length > 0 && s.text.length < MIN_PAGE_CHARS).map((s) => s.page)
    const lowText = emptyPages.length + sparsePages.length

    if (lowText > doc.numPages / 2) {
      throw new PdfError(
        lowText === doc.numPages
          ? 'No readable text was found in this PDF. It may be made of images (for example a scanned deck or slides exported as pictures). StageReady cannot read text from images. Export the deck with selectable text and try again.'
          : `Most pages of this PDF have little or no readable text (${lowText} of ${doc.numPages} pages have fewer than ${MIN_PAGE_CHARS} characters). It may be made of images. Export the deck with selectable text and try again.`,
        emptyPages,
        sparsePages,
      )
    }

    return {
      fileName: file.name,
      file,
      pageCount: doc.numPages,
      slides,
      emptyPages,
      sparsePages,
      totalChars: slides.reduce((sum, s) => sum + s.text.length, 0),
    }
  } finally {
    await task.destroy()
  }
}
