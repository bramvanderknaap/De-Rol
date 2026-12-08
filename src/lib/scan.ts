// Route 2 voor PDF/A: elke pagina opnieuw opbouwen als afbeelding met een onzichtbare,
// doorzoekbare tekstlaag (OCR, Nederlands). Alleen in de browser: gebruikt canvas, pdf.js en Tesseract.
// De OCR-bestanden (Tesseract, Nederlandse taaldata) staan op de eigen site onder /ocr/:
// er gaat niets naar een andere server.

import * as pdfjs from 'pdfjs-dist'
import werker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { zetPdfA } from './pdfa'

pdfjs.GlobalWorkerOptions.workerSrc = werker

export type Voortgang = (pagina: number, totaal: number) => void

// Canvas-jpeg's hebben geen resolutie. Tesseract leidt de paginamaat af van de resolutie in de JFIF-kop,
// dus die zetten we op de gebruikte dpi.
function zetDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0 && String.fromCharCode(...jpeg.slice(6, 10)) === 'JFIF') {
    jpeg[13] = 1
    jpeg[14] = dpi >> 8; jpeg[15] = dpi & 0xff
    jpeg[16] = dpi >> 8; jpeg[17] = dpi & 0xff
  }
  return jpeg
}

async function naarJpeg(canvas: HTMLCanvasElement, kwaliteit: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((ok, fout) => canvas.toBlob((b) => (b ? ok(b) : fout(new Error('jpeg'))), 'image/jpeg', kwaliteit))
  return new Uint8Array(await blob.arrayBuffer())
}

let werkerBelofte: Promise<import('tesseract.js').Worker> | null = null
function ocrWerker() {
  werkerBelofte ??= import('tesseract.js').then(({ createWorker }) =>
    createWorker('nld', 1, {
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr',
      langPath: '/ocr',
      gzip: true,
      workerBlobURL: false,
      cacheMethod: 'none',
    }),
  )
  return werkerBelofte
}

// dpi 200: goed leesbaar en goed te herkennen. Verkleinen: 150 dpi en meer compressie.
export async function bouwOpnieuw(bytes: Uint8Array, titel: string, opties: { dpi?: number; kwaliteit?: number; voortgang?: Voortgang } = {}): Promise<Uint8Array> {
  const dpi = opties.dpi ?? 200
  const kwaliteit = opties.kwaliteit ?? 0.8
  const { PDFDocument } = await import('@cantoo/pdf-lib')
  const bron = await pdfjs.getDocument({ data: bytes.slice() }).promise
  const doel = await PDFDocument.create({ updateMetadata: false })
  const tesseract = await ocrWerker()
  try {
    for (let i = 1; i <= bron.numPages; i++) {
      opties.voortgang?.(i, bron.numPages)
      const pagina = await bron.getPage(i)
      const maat = pagina.getViewport({ scale: 1 })
      const beeld = pagina.getViewport({ scale: dpi / 72 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(beeld.width)
      canvas.height = Math.ceil(beeld.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await pagina.render({ canvasContext: ctx, viewport: beeld, canvas }).promise
      const jpeg = zetDpi(await naarJpeg(canvas, kwaliteit), dpi)
      canvas.width = canvas.height = 0
      const r = await tesseract.recognize(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }), { pdfTitle: titel }, { pdf: true, text: false, blocks: false, hocr: false, tsv: false })
      const los = await PDFDocument.load(new Uint8Array(r.data.pdf!), { updateMetadata: false })
      const [kopie] = await doel.copyPages(los, [0])
      // Terug naar de oorspronkelijke paginamaat (in punten).
      const { width, height } = kopie.getSize()
      if (Math.abs(width - maat.width) > 1 || Math.abs(height - maat.height) > 1) {
        kopie.scaleContent(maat.width / width, maat.height / height)
        kopie.setSize(maat.width, maat.height)
      }
      doel.addPage(kopie)
    }
  } finally {
    await bron.destroy()
  }
  await zetPdfA(doel, titel)
  return doel.save({ useObjectStreams: false })
}
