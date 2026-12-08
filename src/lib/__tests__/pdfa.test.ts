// De volledige keuring is gedaan met de PDF/A-validator van pikepdf (validate_written, '2b') op
// een pdf met ingesloten letter, een OCR-uitvoer van Tesseract en een CMYK-pdf (afgewezen, terecht).
// Deze tests bewaken de onderdelen die daarvoor nodig zijn.
import { describe, expect, test } from 'vitest'
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib'
import { belemmeringen, verklaarPdfA, zetPdfA } from '../pdfa'

async function metStandaardLetter() {
  const doc = await PDFDocument.create()
  const f = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage().drawText('Conclusie', { font: f, size: 11, x: 72, y: 700 })
  return doc.save()
}

describe('PDF/A', () => {
  test('een niet-ingesloten letter staat verklaren in de weg', async () => {
    const r = await verklaarPdfA(await metStandaardLetter())
    expect(r.soort).toBe('niet')
    if (r.soort === 'niet') expect(r.belemmeringen[0]).toMatch(/Letter niet ingesloten \(Helvetica\)/)
  })

  test('CMYK-kleuren in de pagina-inhoud worden gevonden', async () => {
    const doc = await PDFDocument.create()
    const p = doc.addPage()
    const { cmyk } = await import('@cantoo/pdf-lib')
    p.drawRectangle({ x: 10, y: 10, width: 50, height: 50, color: cmyk(0, 1, 1, 0) })
    expect(await belemmeringen(await PDFDocument.load(await doc.save()))).toContain('Gebruikt CMYK-kleuren')
  })

  test('zetPdfA schrijft XMP met pdfaid 2B, sRGB-output intent, ID en gelijke datums', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    doc.addPage()
    await zetPdfA(doc, 'Conclusie & co', new Date(2026, 11, 8, 13, 5, 9))
    const bytes = await doc.save({ useObjectStreams: false })
    const tekst = new TextDecoder('latin1').decode(bytes)
    expect(tekst).toContain('<pdfaid:part>2</pdfaid:part>')
    expect(tekst).toContain('<pdfaid:conformance>B</pdfaid:conformance>')
    expect(tekst).toContain('Conclusie &amp; co')
    expect(tekst).toMatch(/\/S \/GTS_PDFA1/)
    expect(tekst).toMatch(/\/ID \[ <[0-9a-f]{32}> <[0-9a-f]{32}> \]/)
    expect(tekst).toContain("D:20261208130509")
    expect(tekst).toContain('2026-12-08T13:05:09')
    const terug = await PDFDocument.load(bytes)
    expect(terug.catalog.has(PDFName.of('OutputIntents'))).toBe(true)
  })
})
