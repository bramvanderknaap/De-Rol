import { expect, test } from 'vitest'
import { voorgesteldeRoldatum, voorstel } from '../voorstellen'
import type { Opties } from '../dagvaarding'

const O: Opties = { zaak: 'handel', moment: 'concept', meerGedaagden: false, woonplaats: 'nl', consument: false, verkort: false, gemachtigde: false }

test('handel: eerste woensdag na de termijn van een week', () => {
  // Betekend dinsdag 8 december 2026: termijn eindigt dinsdag 15 december, vroegste roldatum woensdag 16 december.
  expect(voorgesteldeRoldatum(new Date(2026, 11, 8), O)).toEqual(new Date(2026, 11, 16))
  // Betekend woensdag 9 december: vroegste roldatum donderdag 17 december, dus woensdag 23 december.
  expect(voorgesteldeRoldatum(new Date(2026, 11, 9), O)).toEqual(new Date(2026, 11, 23))
})

test('roldatum-voorstel noemt woensdag 10.00 uur en de berekende datum', () => {
  const v = voorstel('11', O, new Date(2026, 11, 8), true)!
  expect(v.tekst).toContain('woensdag 16 december 2026')
  expect(v.tekst).toContain('10.00 uur')
  expect(v.tekst).not.toMatch(/woensdag woensdag/)
})

test('inhoud en deurwaarder: geen tekst, wel uitleg', () => {
  expect(voorstel('9', O, new Date(), false)).toMatchObject({ tekst: '' })
  expect(voorstel('1', O, new Date(), false)!.toelichting).toMatch(/deurwaarder/)
})

test('kanton zonder griffierecht in het verstekvoorstel', () => {
  expect(voorstel('13', { ...O, zaak: 'kanton' }, new Date(), false)!.tekst).not.toMatch(/griffierecht/)
})
