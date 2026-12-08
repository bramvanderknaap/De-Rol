// Omzetten naar PDF/A-2b, in de browser.
//
// Twee routes:
// 1. Verklaren: een pdf waarin alle letters zijn ingesloten en die verder niets bevat wat PDF/A verbiedt,
//    krijgt de gegevens die PDF/A vraagt (XMP-metadata met pdfaid, sRGB-output intent, bestands-ID).
//    De pagina's zelf blijven onaangeroerd.
// 2. Opnieuw opbouwen (zie scan.ts): elke pagina wordt een afbeelding met een onzichtbare,
//    doorzoekbare tekstlaag (OCR). Voor scans, en voor pdf's die route 1 niet haalt.
//
// Getest met de PDF/A-validator van pikepdf (validate_written, '2b'); zie src/lib/__tests__/pdfa.test.ts.

import type { PDFDict as Dict, PDFDocument as Doc } from '@cantoo/pdf-lib'
import { SRGB_ICC } from './srgb-icc'

type Lib = typeof import('@cantoo/pdf-lib')

export type Belemmering = string

function b64(s: string): Uint8Array {
  const bin = atob(s)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function xmlVeilig(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// PDF-datum en XMP-datum van hetzelfde moment (ze moeten gelijk zijn in PDF/A).
function datums(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  const min = -d.getTimezoneOffset()
  const teken = min >= 0 ? '+' : '-'
  const [uu, mm] = [p(Math.floor(Math.abs(min) / 60)), p(Math.abs(min) % 60)]
  const basis = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  const pdf = `D:${basis}${teken}${uu}'${mm}'`
  const xmp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${teken}${uu}:${mm}`
  return { pdf, xmp }
}

const PRODUCENT = 'De Rol (Legal Pace)'

function xmp(titel: string | undefined, xmpDatum: string): string {
  const titelXml = titel ? `\n      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlVeilig(titel)}</rdf:li></rdf:Alt></dc:title>` : ''
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
        xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"
        xmlns:dc="http://purl.org/dc/elements/1.1/"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/"
        xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
      <pdfaid:part>2</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
      <dc:format>application/pdf</dc:format>${titelXml}
      <xmp:CreateDate>${xmpDatum}</xmp:CreateDate>
      <xmp:ModifyDate>${xmpDatum}</xmp:ModifyDate>
      <xmp:MetadataDate>${xmpDatum}</xmp:MetadataDate>
      <pdf:Producer>${PRODUCENT}</pdf:Producer>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`
}

// Zet de PDF/A-2b-gegevens in een geopend document. Vervangt bestaande metadata en output intents.
export async function zetPdfA(doc: Doc, titel?: string, nu = new Date()): Promise<void> {
  const { PDFName, PDFHexString, PDFString, PDFDict } = await import('@cantoo/pdf-lib')
  const ctx = doc.context
  const { pdf: pdfDatum, xmp: xmpDatum } = datums(nu)

  // Info: alleen velden die ook in de XMP staan, zodat ze overeenkomen.
  const info = ctx.obj({}) as Dict
  if (titel) info.set(PDFName.of('Title'), PDFHexString.fromText(titel))
  info.set(PDFName.of('Producer'), PDFHexString.fromText(PRODUCENT))
  info.set(PDFName.of('CreationDate'), PDFString.of(pdfDatum))
  info.set(PDFName.of('ModDate'), PDFString.of(pdfDatum))
  ctx.trailerInfo.Info = ctx.register(info)

  const xml = new TextEncoder().encode(xmp(titel, xmpDatum))
  const meta = ctx.stream(xml, { Type: 'Metadata', Subtype: 'XML' })
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(meta))

  const icc = ctx.flateStream(b64(SRGB_ICC), { N: 3 })
  const intent = ctx.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    DestOutputProfile: ctx.register(icc),
  })
  doc.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.register(intent)]))

  // Openingsactie (bijvoorbeeld "open op pagina 1") en extra acties weg: niet nodig voor een processtuk,
  // en acties zijn in PDF/A beperkt toegestaan.
  doc.catalog.delete(PDFName.of('OpenAction'))
  doc.catalog.delete(PDFName.of('AA'))

  const id = crypto.getRandomValues(new Uint8Array(16))
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(hex(id)), PDFHexString.of(hex(id))])

  // Annotaties moeten afdrukbaar zijn en niet verborgen (PDF/A-2, 6.3.2).
  for (const pagina of doc.getPages()) {
    // Paginaovergangen (voor presentaties) zijn voor processtukken zinloos; weg ermee.
    pagina.node.delete(PDFName.of('Trans'))
    const annots = pagina.node.Annots()
    if (!annots) continue
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i)
      if (!(a instanceof PDFDict)) continue
      a.set(PDFName.of('F'), ctx.obj(4))
    }
  }
}

// Zoekt wat route 1 (verklaren) in de weg staat. Leeg = kan.
export async function belemmeringen(doc: Doc): Promise<Belemmering[]> {
  const lib: Lib = await import('@cantoo/pdf-lib')
  const { PDFName, PDFDict, PDFArray, PDFRawStream, PDFStream, decodePDFRawStream } = lib
  const uit = new Set<string>()
  const naam = (d: Dict, k: string) => d.get(PDFName.of(k))?.toString()

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : undefined
    if (!dict) continue
    const type = naam(dict, 'Type')
    const sub = naam(dict, 'Subtype')
    if (type === '/Font' && sub !== '/Type3' && sub !== '/Type0') {
      const fd = dict.lookup(PDFName.of('FontDescriptor'))
      const ingesloten = fd instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => fd.has(PDFName.of(k)))
      if (!ingesloten) uit.add(`Letter niet ingesloten (${naam(dict, 'BaseFont')?.replace(/^\//, '') ?? 'onbekend'})`)
    }
    if (type === '/Font' && sub === '/Type0') {
      const af = dict.lookup(PDFName.of('DescendantFonts'))
      const kind = af instanceof PDFArray ? af.lookup(0) : undefined
      const fd = kind instanceof PDFDict ? kind.lookup(PDFName.of('FontDescriptor')) : undefined
      const ingesloten = fd instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => fd.has(PDFName.of(k)))
      if (!ingesloten) uit.add(`Letter niet ingesloten (${naam(dict, 'BaseFont')?.replace(/^\//, '') ?? 'onbekend'})`)
    }
    if (dict.has(PDFName.of('JS')) || naam(dict, 'S') === '/JavaScript') uit.add('Bevat JavaScript')
    if (naam(dict, 'S') === '/Launch') uit.add('Bevat een opdracht om een programma te starten')
    if (type === '/EmbeddedFile' || type === '/Filespec') uit.add('Bevat bijgevoegde bestanden')
    if (dict.has(PDFName.of('Encrypt'))) uit.add('Beveiligd')
    const filter = dict.get(PDFName.of('Filter'))?.toString() ?? ''
    if (filter.includes('LZWDecode')) uit.add('Gebruikt LZW-compressie')
    if (dict.toString().includes('/DeviceCMYK')) uit.add('Gebruikt CMYK-kleuren')
  }

  // Inhoud van pagina's en formulieren: CMYK-kleuroperatoren (k, K) passen niet bij een sRGB-output intent.
  const inhoud: unknown[] = []
  for (const pagina of doc.getPages()) {
    const c = pagina.node.get(PDFName.of('Contents'))
    const opgezocht = c ? doc.context.lookup(c) : undefined
    if (opgezocht instanceof PDFArray) for (let i = 0; i < opgezocht.size(); i++) inhoud.push(opgezocht.lookup(i))
    else if (opgezocht) inhoud.push(opgezocht)
  }
  for (const [, obj] of doc.context.enumerateIndirectObjects()) if (obj instanceof PDFStream && naam(obj.dict, 'Subtype') === '/Form') inhoud.push(obj)
  for (const s of inhoud) {
    if (!(s instanceof PDFRawStream)) continue
    try {
      const tekst = new TextDecoder('latin1').decode(decodePDFRawStream(s).decode())
      if (/(?:^|\s)(?:-?\d*\.?\d+\s+){4}[kK](?=\s)/.test(tekst)) uit.add('Gebruikt CMYK-kleuren')
    } catch { /* onbekende compressie: niet te lezen, dan ook niet te beoordelen */ }
  }
  return [...uit]
}

export type PdfAUitslag =
  | { soort: 'ok'; bytes: Uint8Array; route: 'verklaard' }
  | { soort: 'niet'; belemmeringen: Belemmering[] }

// Route 1: verklaren. Alleen als niets het in de weg staat; anders route 2 (scan.ts).
export async function verklaarPdfA(bytes: Uint8Array, titel?: string): Promise<PdfAUitslag> {
  const { PDFDocument } = await import('@cantoo/pdf-lib')
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const b = await belemmeringen(doc)
  if (b.length) return { soort: 'niet', belemmeringen: b }
  await zetPdfA(doc, titel)
  return { soort: 'ok', bytes: await doc.save({ useObjectStreams: false }), route: 'verklaard' }
}
