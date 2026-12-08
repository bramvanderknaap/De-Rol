// Opmaak van een Word-bestand (.docx) in lijn brengen met art. 2.13 van het procesreglement:
// A4, marges van ten minste 2,5 cm, lopende tekst ten minste 11 punt, regelafstand ten minste 1.
// Alleen wat te klein is, wordt groter gemaakt; de inhoud blijft ongemoeid.
// Voetnoten, kop- en voetteksten en superscript (zoals voetnootverwijzingen) worden niet aangepast.

const A4 = { w: 11906, h: 16838 } // twips (1/20 punt)
const MARGE = 1418 // 2,5 cm = 1417,3 twips, naar boven afgerond
const MIN_HALVE_PUNTEN = 22 // 11 punt
const ENKEL = 240 // regelafstand 1 bij lineRule="auto"
const MIN_VAST = 264 // 13,2 punt: enkele regelafstand bij 11 punt (1,2 × lettergrootte)

export type Wijziging = string

const UITGESLOTEN_STIJL = /footnote|endnote|voetnoot|eindnoot|header|footer|koptekst|voettekst|caption/i

function attr(tag: string, naam: string): string | undefined {
  return tag.match(new RegExp(`\\b${naam}="([^"]*)"`))?.[1]
}

function zetAttr(tag: string, naam: string, waarde: string | number): string {
  const re = new RegExp(`\\b${naam}="[^"]*"`)
  return re.test(tag) ? tag.replace(re, `${naam}="${waarde}"`) : tag.replace(/\s*\/?>$/, (eind) => ` ${naam}="${waarde}"${eind}`)
}

type Teller = { pagina: number; marge: number; letter: number; regel: number }
export type Onderdeel = keyof Teller
export const ONDERDELEN: Onderdeel[] = ['pagina', 'marge', 'letter', 'regel']
// Welke onderdelen mogen worden aangepast; de rest blijft zoals het is.
let MAG: Set<Onderdeel> = new Set(ONDERDELEN)
const mag = (o: Onderdeel) => MAG.has(o)

function pasPaginaAan(xml: string, t: Teller): string {
  xml = xml.replace(/<w:pgSz\b[^>]*\/>/g, (tag) => {
    const liggend = attr(tag, 'w:orient') === 'landscape'
    const [w, h] = liggend ? [A4.h, A4.w] : [A4.w, A4.h]
    if (Number(attr(tag, 'w:w')) === w && Number(attr(tag, 'w:h')) === h) return tag
    t.pagina++
    if (!mag('pagina')) return tag
    return zetAttr(zetAttr(tag, 'w:w', w), 'w:h', h)
  })
  return xml.replace(/<w:pgMar\b[^>]*\/>/g, (tag) => {
    let nieuw = tag
    for (const kant of ['w:top', 'w:right', 'w:bottom', 'w:left']) {
      const v = Number(attr(nieuw, kant) ?? 0)
      if (Math.abs(v) < MARGE) {
        t.marge++
        // Een negatieve boven-/ondermarge betekent "precies"; het teken houden we.
        if (mag('marge')) nieuw = zetAttr(nieuw, kant, v < 0 ? -MARGE : MARGE)
      }
    }
    return nieuw
  })
}

function pasLetterEnRegelAan(xml: string, t: Teller): string {
  // Lettergrootte in elk rPr-blok, behalve superscript/subscript (voetnootverwijzingen).
  xml = xml.replace(/<w:rPr>([\s\S]*?)<\/w:rPr>/g, (blok, binnen: string) => {
    if (/<w:vertAlign\b/.test(binnen)) return blok
    const nieuw = binnen.replace(/<w:(sz|szCs) w:val="(\d+)"\/>/g, (tag, soort: string, v: string) => {
      if (Number(v) >= MIN_HALVE_PUNTEN) return tag
      if (soort === 'sz') t.letter++
      if (!mag('letter')) return tag
      return `<w:${soort} w:val="${MIN_HALVE_PUNTEN}"/>`
    })
    return `<w:rPr>${nieuw}</w:rPr>`
  })
  return xml.replace(/<w:spacing\b[^>]*\/>/g, (tag) => {
    const regel = attr(tag, 'w:line')
    if (regel === undefined) return tag
    const soort = attr(tag, 'w:lineRule') ?? 'auto'
    const v = Number(regel)
    if (soort === 'auto' && v < ENKEL) { t.regel++; return mag('regel') ? zetAttr(tag, 'w:line', ENKEL) : tag }
    if (soort !== 'auto' && v < MIN_VAST) { t.regel++; return mag('regel') ? zetAttr(zetAttr(tag, 'w:line', ENKEL), 'w:lineRule', 'auto') : tag }
    return tag
  })
}

function pasStijlenAan(xml: string, t: Teller): string {
  // docDefaults en alle stijlen, behalve die voor voetnoten, kop-/voetteksten en bijschriften.
  xml = xml.replace(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/, (blok) => pasLetterEnRegelAan(blok, t))
  xml = xml.replace(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g, (stijl) => {
    const id = attr(stijl.slice(0, stijl.indexOf('>') + 1), 'w:styleId') ?? ''
    const naam = stijl.match(/<w:name w:val="([^"]*)"/)?.[1] ?? ''
    if (UITGESLOTEN_STIJL.test(id) || UITGESLOTEN_STIJL.test(naam)) return stijl
    return pasLetterEnRegelAan(stijl, t)
  })
  // Zonder lettergrootte in docDefaults is de standaard 10 punt: dan expliciet 11 punt zetten.
  if (!mag('letter')) {
    if (!/<w:rPrDefault>[\s\S]*?<w:sz w:val=/.test(xml)) t.letter++
  } else if (/<w:rPrDefault>/.test(xml) && !/<w:rPrDefault>[\s\S]*?<w:sz w:val=/.test(xml)) {
    xml = xml.replace(/<w:rPrDefault>\s*<w:rPr>/, `<w:rPrDefault><w:rPr><w:sz w:val="${MIN_HALVE_PUNTEN}"/><w:szCs w:val="${MIN_HALVE_PUNTEN}"/>`)
    t.letter++
  } else if (!/<w:rPrDefault>/.test(xml)) {
    xml = xml.replace(/<w:docDefaults>/, `<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="${MIN_HALVE_PUNTEN}"/><w:szCs w:val="${MIN_HALVE_PUNTEN}"/></w:rPr></w:rPrDefault>`)
    if (!/<w:docDefaults>/.test(xml)) xml = xml.replace(/(<w:styles\b[^>]*>)/, `$1<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="${MIN_HALVE_PUNTEN}"/><w:szCs w:val="${MIN_HALVE_PUNTEN}"/></w:rPr></w:rPrDefault></w:docDefaults>`)
    t.letter++
  }
  return xml
}

export type WordUitslag = { bytes: Uint8Array; wijzigingen: Wijziging[]; onderdelen: Onderdeel[] }

export const WIJZIGING: Record<Onderdeel, string> = {
  pagina: 'paginaformaat naar A4',
  marge: 'marges naar 2,5 cm',
  letter: 'lettergrootte naar 11 punt',
  regel: 'regelafstand naar minimaal 1',
}

// Past alleen de gekozen onderdelen aan (standaard: alle). 'onderdelen' zegt wat er aangepast is.
export async function pasWordAan(docx: Uint8Array, alleen: Onderdeel[] = ONDERDELEN): Promise<WordUitslag> {
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate')
  const bestanden = unzipSync(docx)
  const doc = bestanden['word/document.xml']
  if (!doc) throw new Error('Geen Word-document (word/document.xml ontbreekt).')
  const t: Teller = { pagina: 0, marge: 0, letter: 0, regel: 0 }
  MAG = new Set(alleen)
  try {
    bestanden['word/document.xml'] = strToU8(pasLetterEnRegelAan(pasPaginaAan(strFromU8(doc), t), t))
    if (bestanden['word/styles.xml']) bestanden['word/styles.xml'] = strToU8(pasStijlenAan(strFromU8(bestanden['word/styles.xml']), t))
  } finally {
    MAG = new Set(ONDERDELEN)
  }
  const onderdelen = ONDERDELEN.filter((o) => t[o] > 0 && alleen.includes(o))
  const wijzigingen = onderdelen.map((o) => WIJZIGING[o])
  if (!wijzigingen.length) return { bytes: docx, wijzigingen, onderdelen }
  // [Content_Types].xml moet in een docx als eerste staan; fflate houdt de volgorde van het object aan.
  return { bytes: zipSync(bestanden, { level: 6 }), wijzigingen, onderdelen }
}

// Welke onderdelen niet voldoen, zonder iets aan te passen.
export async function controleerWord(docx: Uint8Array): Promise<Onderdeel[]> {
  return (await pasWordAan(docx)).onderdelen
}
