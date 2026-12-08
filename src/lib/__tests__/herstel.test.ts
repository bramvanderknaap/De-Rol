import { describe, expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { herstelPdf, nummerProducties, omschrijvingUit, productieNaam, schoneNaam } from '../herstel'
import { controleerBestandsnaam, leesProductienaam } from '../bestandsnaam'

async function proefPdf(paginas: number, opslaan?: Parameters<PDFDocument['save']>[0]) {
  const doc = await PDFDocument.create()
  const letter = await doc.embedFont(StandardFonts.TimesRoman)
  for (let i = 0; i < paginas; i++) {
    const p = doc.addPage([595.28, 841.89])
    // Veel tekst per pagina, zodat elke pagina een paar kB weegt.
    for (let r = 0; r < 40; r++) p.drawText(`Pagina ${i + 1} regel ${r} ${'x'.repeat(60)}`, { x: 72, y: 780 - r * 16, size: 11, font: letter })
  }
  return doc.save({ useObjectStreams: false, ...opslaan })
}

describe('namen', () => {
  test('apostrof binnen een woord valt weg', () => {
    expect(schoneNaam("productie 5 foto's installatieruimte.pdf")).toBe('productie 5 fotos installatieruimte.pdf')
  })

  test('accenten en symbolen eruit', () => {
    const naam = schoneNaam('Dagvaarding café & co (définitief)!.pdf')
    expect(naam).toBe('Dagvaarding cafe en co definitief.pdf')
    expect(controleerBestandsnaam(naam).every((b) => b.status !== 'fout')).toBe(true)
  })
  test('omschrijving uit een rommelige naam', () => {
    expect(omschrijvingUit('Productie 3 - Koopovereenkomst (getekend).pdf')).toBe('Koopovereenkomst getekend')
    expect(omschrijvingUit('EIS – productie 2 – e-mail 4 maart.pdf')).toBe('e-mail 4 maart')
    expect(omschrijvingUit('07_Factuur_Ångström.pdf')).toBe('Factuur_Angstrom')
  })
  test('productienaam volgt bijlage II en wordt weer herkend', () => {
    const naam = productieNaam('EIS', 4, 'Brief van 3 mei')
    expect(naam).toBe('EIS – productie 4 – Brief van 3 mei.pdf')
    expect(leesProductienaam(naam)).toMatchObject({ partij: 'EIS', nummer: 4 })
  })
  test('doorlopend nummeren vanaf een gekozen nummer', () => {
    const uit = nummerProducties([{ id: 'a', naam: 'contract.pdf' }, { id: 'b', naam: 'Productie 9 - brief.pdf' }], 'GED', 5)
    expect(uit.map((u) => u.naam)).toEqual(['GED – productie 5 – contract.pdf', 'GED – productie 6 – brief.pdf'])
  })
})

describe('pdf herstellen', () => {
  test('een goed bestand blijft byte voor byte gelijk', async () => {
    const bytes = await proefPdf(2)
    const r = await herstelPdf(bytes, 'a.pdf')
    expect(r.soort).toBe('ok')
    if (r.soort === 'ok') { expect(r.delen[0].bytes).toBe(bytes); expect(r.wat).toEqual([]) }
  })

  test('beveiliging met wachtwoord: eerst vragen, dan verwijderen', async () => {
    const doc = await PDFDocument.load(await proefPdf(2))
    doc.encrypt({ userPassword: '1234', ownerPassword: 'geheim' })
    const bytes = await doc.save({ useObjectStreams: false })
    expect(await herstelPdf(bytes, 'a.pdf')).toEqual({ soort: 'wachtwoord', fout: false })
    expect(await herstelPdf(bytes, 'a.pdf', { wachtwoord: 'fout' })).toEqual({ soort: 'wachtwoord', fout: true })
    const r = await herstelPdf(bytes, 'a.pdf', { wachtwoord: '1234' })
    expect(r.soort).toBe('ok')
    if (r.soort === 'ok') {
      expect(r.wat).toContain('beveiliging verwijderd')
      const open = await PDFDocument.load(r.delen[0].bytes)
      expect(open.isEncrypted).toBe(false)
      expect(open.getPageCount()).toBe(2)
    }
  })

  test('te groot: gesplitst in delen onder de grens, met alle pagina\'s', async () => {
    const bytes = await proefPdf(30)
    const grens = Math.floor(bytes.byteLength / 2.5)
    const r = await herstelPdf(bytes, 'EIS – productie 4 – scans.pdf', { grens })
    expect(r.soort).toBe('ok')
    if (r.soort === 'ok') {
      expect(r.delen.length).toBeGreaterThanOrEqual(3)
      let paginas = 0
      for (const [i, d] of r.delen.entries()) {
        expect(d.bytes.byteLength).toBeLessThanOrEqual(grens)
        expect(d.naam).toBe(`EIS – productie 4 – scans deel ${i + 1}.pdf`)
        expect(leesProductienaam(d.naam)).toMatchObject({ nummer: 4, deel: i + 1 })
        paginas += (await PDFDocument.load(d.bytes)).getPageCount()
      }
      expect(paginas).toBe(30)
    }
  })
})

test('delen van één productie houden één nummer bij hernummeren', () => {
  const uit = nummerProducties([
    { id: 'a', naam: 'EIS – productie 7 – scans deel 1.pdf' },
    { id: 'b', naam: 'EIS – productie 7 – scans deel 2.pdf' },
    { id: 'c', naam: 'brief.pdf' },
  ], 'EIS', 1)
  expect(uit.map((u) => u.naam)).toEqual(['EIS – productie 1 – scans deel 1.pdf', 'EIS – productie 1 – scans deel 2.pdf', 'EIS – productie 2 – brief.pdf'])
})

test('"Prod. 3" wordt als productie herkend', async () => {
  const { lijktProductie } = await import('../bestandsnaam')
  expect(lijktProductie('Prod. 3 - Scans.pdf')).toBe(true)
  expect(lijktProductie('Dagvaarding.pdf')).toBe(false)
})

test('los nummer uit rommelige namen', async () => {
  const { losNummer } = await import('../herstel')
  expect(losNummer('productie 1 koopovereenkomst.pdf')).toBe(1)
  expect(losNummer('Prod. 3 - Scans.pdf')).toBe(3)
  expect(losNummer('07_factuur.pdf')).toBe(7)
  expect(losNummer('EIS – productie 12 – brief.pdf')).toBe(12)
  expect(losNummer('brief.pdf')).toBeUndefined()
})
