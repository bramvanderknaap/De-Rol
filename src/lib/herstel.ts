// Herstellen van wat de controle vindt. Het origineel blijft altijd ongemoeid:
// elke functie hier maakt een nieuw bestand.

import { leesProductienaam } from './bestandsnaam'
import { herstelTekens } from './tekens'

// Bron: Rechtspraak, "Een bestand kan tot 25 MB groot zijn". We nemen de voorzichtige lezing: 25.000.000 bytes.
export const MAX_BYTES = 25 * 1000 * 1000

// ---------- namen ----------

const VERVANG: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', œ: 'oe', Œ: 'OE', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', '&': 'en', '+': 'en' }

// Accenten eraf (é → e), symbolen weg. Toegestaan: letters, cijfers, spatie, punt, liggend streepje,
// koppelteken en gedachtestreepje (dat laatste gebruikt de Rechtspraak in haar eigen voorbeeld).
export function zonderAccenten(s: string): string {
  return [...s.normalize('NFD').replace(/\p{M}/gu, '')]
    .map((t) => VERVANG[t] ?? t)
    .join('')
}

export function schoneBasis(s: string): string {
  return zonderAccenten(herstelTekens(s))
    .replace(/(\p{L})['’‘`´](\p{L})/gu, '$1$2') // foto's -> fotos
    .replace(/[^A-Za-z0-9 ._\-–]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*([–-])\s*(?=[–-])/g, '$1')
    .replace(/^[\s.\-–_]+|[\s.\-–_]+$/g, '')
}

export function schoneNaam(naam: string): string {
  const basis = schoneBasis(naam.replace(/\.pdf$/i, '')) || 'stuk'
  return `${basis}.pdf`
}

// Omschrijving uit een bestandsnaam halen: "Productie 3 - Koopovereenkomst (getekend).pdf" → "Koopovereenkomst getekend".
export function omschrijvingUit(naam: string): string {
  const p = leesProductienaam(naam)
  if (p) return schoneBasis(p.omschrijving.replace(/\bdeel\s+\d+\b/i, '')) || 'productie'
  const zonder = naam
    .replace(/\.pdf$/i, '')
    .replace(/^(EIS|GED[0-9,\- ]*)\s*[–-]?\s*/i, '')
    .replace(/\b(prod(uctie)?\.?)\s*(nr\.?\s*)?\d+\b/gi, ' ')
    .replace(/^\s*\d+\s*[.)_\-–]?\s*/, '')
  return schoneBasis(zonder) || 'productie'
}

// Nummer uit een naam die (nog) niet het patroon volgt: "productie 1 koop", "Prod. 3 - scans", "07_factuur".
export function losNummer(naam: string): number | undefined {
  const p = leesProductienaam(naam)
  if (p) return p.nummer
  const m = naam.match(/\bprod(?:uctie)?\.?\s*(?:nr\.?\s*)?(\d+)/i) ?? naam.match(/^\s*(\d+)(?!\d)/)
  return m ? Number(m[1]) : undefined
}

export function productieNaam(partij: string, nummer: number, omschrijving: string, deel?: number): string {
  const o = schoneBasis(omschrijving) || 'productie'
  return `${partij} – productie ${nummer} – ${o}${deel ? ` deel ${deel}` : ''}.pdf`
}

export function metDeel(naam: string, deel: number): string {
  const basis = naam.replace(/\.pdf$/i, '').replace(/\s+deel\s+\d+$/i, '')
  return `${basis} deel ${deel}.pdf`
}

// ---------- pdf ----------

export type Herstelde = { naam: string; bytes: Uint8Array }

export type PdfUitslag =
  | { soort: 'ok'; delen: Herstelde[]; wat: string[] }
  | { soort: 'wachtwoord'; fout: boolean }
  | { soort: 'fout'; melding: string }

function heeftEncrypt(bytes: Uint8Array): boolean {
  const tekst = new TextDecoder('latin1').decode(bytes)
  return /\/Encrypt\s+(\d+\s+\d+\s+R|<<)/.test(tekst)
}

export type Opbouwen = (bytes: Uint8Array, opties: { dpi: number; kwaliteit: number }) => Promise<Uint8Array>

export type HerstelOpties = {
  wachtwoord?: string
  grens?: number
  pdfa?: boolean // omzetten naar PDF/A-2b
  ocr?: boolean // tekst herkennen (en daarmee ook PDF/A)
  verklein?: boolean // kleiner maken in plaats van splitsen
  opbouwen?: Opbouwen // route 2: pagina's opnieuw opbouwen met tekstlaag (alleen in de browser)
}

// Herstelt in deze volgorde: beveiliging, PDF/A en tekstlaag, grootte.
// Een bestand dat al goed is, wordt byte voor byte gelaten, zodat een PDF/A-bestand niet onnodig opnieuw wordt opgeslagen.
export async function herstelPdf(bytes: Uint8Array, naam: string, opties: HerstelOpties = {}): Promise<PdfUitslag> {
  const grens = opties.grens ?? MAX_BYTES
  const beveiligd = heeftEncrypt(bytes)
  const omzetten = !!(opties.pdfa || opties.ocr || opties.verklein)
  if (!beveiligd && !omzetten && bytes.byteLength <= grens) return { soort: 'ok', delen: [{ naam, bytes }], wat: [] }

  const { PDFDocument } = await import('@cantoo/pdf-lib')
  const wat: string[] = []
  let werk = bytes

  if (beveiligd) {
    try {
      const doc = await PDFDocument.load(bytes, { password: opties.wachtwoord ?? '', updateMetadata: false, ignoreEncryption: false })
      werk = await doc.save({ useObjectStreams: false })
    } catch (e) {
      const m = String((e as Error)?.message ?? e)
      if (/password/i.test(m)) return { soort: 'wachtwoord', fout: opties.wachtwoord !== undefined }
      return { soort: 'fout', melding: 'Het bestand kon niet worden geopend om aan te passen.' }
    }
    if (heeftEncrypt(werk)) return { soort: 'fout', melding: 'De beveiliging kon niet worden verwijderd.' }
    wat.push('beveiliging verwijderd')
  }

  const titel = naam.replace(/\.pdf$/i, '')
  try {
    if ((opties.verklein || opties.ocr) && opties.opbouwen) {
      werk = await opties.opbouwen(werk, opties.verklein ? { dpi: 150, kwaliteit: 0.6 } : { dpi: 200, kwaliteit: 0.8 })
      wat.push(opties.verklein ? 'verkleind' : 'tekst herkend (OCR)', 'PDF/A gemaakt')
    } else if (opties.pdfa) {
      const { verklaarPdfA } = await import('./pdfa')
      const r = await verklaarPdfA(werk, titel)
      if (r.soort === 'ok') {
        werk = r.bytes
        wat.push("PDF/A gemaakt (pagina's ongewijzigd)")
      } else if (opties.opbouwen) {
        werk = await opties.opbouwen(werk, { dpi: 200, kwaliteit: 0.8 })
        wat.push(`PDF/A gemaakt als scan met tekstlaag (${r.belemmeringen.join(', ').toLowerCase()})`)
      } else {
        return { soort: 'fout', melding: `PDF/A lukt niet: ${r.belemmeringen.join(', ').toLowerCase()}.` }
      }
    }
  } catch {
    return { soort: 'fout', melding: 'Omzetten is mislukt. Het bestand is mogelijk beschadigd.' }
  }

  if (werk.byteLength <= grens) return { soort: 'ok', delen: [{ naam, bytes: werk }], wat }

  const doc = await PDFDocument.load(werk, { updateMetadata: false })
  const delen = await splits(doc, PDFDocument, naam, grens)
  if (!delen) return { soort: 'fout', melding: 'Het bestand kon niet klein genoeg worden gesplitst. Eén pagina is mogelijk al groter dan 25 MB.' }
  wat.push(`gesplitst in ${delen.length} delen`)
  return { soort: 'ok', delen, wat }
}

type Lib = typeof import('@cantoo/pdf-lib')
type Doc = Awaited<ReturnType<Lib['PDFDocument']['load']>>

// Kopieert de PDF/A-gegevens (XMP-metadata en output intent) mee naar een deel,
// zodat het deel dezelfde PDF/A-verklaring houdt als het origineel.
async function kopieerPdfA(bron: Doc, doel: Doc) {
  const { PDFName, PDFObjectCopier } = await import('@cantoo/pdf-lib')
  const kopieer = PDFObjectCopier.for(bron.context, doel.context)
  for (const sleutel of ['Metadata', 'OutputIntents', 'Lang', 'MarkInfo']) {
    const waarde = bron.catalog.get(PDFName.of(sleutel))
    if (waarde) doel.catalog.set(PDFName.of(sleutel), kopieer.copy(waarde))
  }
  const info = bron.context.trailerInfo.Info
  if (info) doel.context.trailerInfo.Info = kopieer.copy(info)
  if (bron.context.trailerInfo.ID) doel.context.trailerInfo.ID = kopieer.copy(bron.context.trailerInfo.ID)
}

async function maakDeel(lib: Lib['PDFDocument'], bron: Doc, van: number, tot: number): Promise<Uint8Array> {
  const deel = await lib.create({ updateMetadata: false })
  const paginas = await deel.copyPages(bron, Array.from({ length: tot - van }, (_, i) => van + i))
  paginas.forEach((p) => deel.addPage(p))
  await kopieerPdfA(bron, deel)
  return deel.save({ useObjectStreams: false })
}

async function splits(bron: Doc, lib: Lib['PDFDocument'], naam: string, grens: number): Promise<Herstelde[] | null> {
  // Ruim onder de grens blijven, zodat elk deel ook bij de strengste lezing past.
  const doel = Math.floor(grens * 0.92)
  const totaal = bron.getPageCount()
  const uit: Uint8Array[] = []
  let begin = 0
  while (begin < totaal) {
    // Zoek binair het grootste aantal pagina's dat onder de grens blijft.
    let laag = 1
    let hoog = totaal - begin
    let beste: Uint8Array | null = null
    let besteAantal = 0
    while (laag <= hoog) {
      const midden = Math.floor((laag + hoog) / 2)
      const bytes = await maakDeel(lib, bron, begin, begin + midden)
      if (bytes.byteLength <= doel || (midden === 1 && bytes.byteLength <= grens)) {
        beste = bytes
        besteAantal = midden
        laag = midden + 1
      } else {
        hoog = midden - 1
      }
    }
    if (!beste) return null
    uit.push(beste)
    begin += besteAantal
  }
  return uit.map((bytes, i) => ({ naam: metDeel(naam, i + 1), bytes }))
}

// ---------- producties ----------

export type ProductieIn = { id: string; naam: string }
export type ProductieUit = { id: string; naam: string; nummer: number; omschrijving: string }

// Nummert producties doorlopend in de gegeven volgorde, vanaf `vanaf` (art. 2.14: eigen doorlopende nummering per partij).
export function nummerProducties(lijst: ProductieIn[], partij: string, vanaf: number): ProductieUit[] {
  const uit: ProductieUit[] = []
  let nummer = vanaf - 1
  let vorige: string | null = null
  for (const p of lijst) {
    const gelezen = leesProductienaam(p.naam)
    // Delen van één productie ("… deel 1", "… deel 2") houden samen één nummer.
    const sleutel = gelezen?.deel ? `${gelezen.partij}-${gelezen.nummer}` : null
    if (!sleutel || sleutel !== vorige) nummer++
    vorige = sleutel
    const omschrijving = omschrijvingUit(p.naam)
    uit.push({ id: p.id, nummer, omschrijving, naam: productieNaam(partij, nummer, omschrijving, gelezen?.deel) })
  }
  return uit
}

export function productieoverzicht(partij: string, rijen: { nummer: number; omschrijving: string; paginas?: number }[]): string {
  const kop = `Productieoverzicht ${partij.startsWith('EIS') ? 'eiser' : 'gedaagde'}`
  const regels = rijen.map((r) => `Productie ${r.nummer}\t${r.omschrijving}${r.paginas ? `\t${r.paginas} p.` : ''}`)
  return `${kop}\n\n${regels.join('\n')}\n`
}

// ---------- zip ----------

export async function maakZip(bestanden: Herstelde[]): Promise<Blob> {
  const { zipSync } = await import('fflate')
  const inhoud: Record<string, [Uint8Array, { level: 0 }]> = {}
  for (const b of bestanden) {
    let naam = b.naam
    let n = 2
    while (inhoud[naam]) naam = b.naam.replace(/(\.[^.]+)?$/, ` (${n++})$1`)
    // Pdf's zijn al gecomprimeerd: opslaan zonder extra compressie is sneller en even klein.
    inhoud[naam] = [b.bytes, { level: 0 }]
  }
  const zip = zipSync(inhoud)
  return new Blob([zip as BlobPart], { type: 'application/zip' })
}

export function download(blob: Blob, naam: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = naam
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
