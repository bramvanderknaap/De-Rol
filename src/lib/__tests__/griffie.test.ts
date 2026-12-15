import { describe, expect, it } from 'vitest'
import { isTechnisch, waarschijnlijkePartij } from '../dossier'
import { stelBerichtOp } from '../../components/Griffie'

describe('griffie', () => {
  it('scheidt eisen van Mijn Rechtspraak van het procesreglement', () => {
    expect(isTechnisch({ status: 'fout', titel: 'Geen PDF/A', bron: 'Art. 2.6, voetnoot 2' })).toBe(true)
    expect(isTechnisch({ status: 'fout', titel: 'Symbolen in de naam', bron: 'Rechtspraak, veelgestelde vragen digitaal procederen' })).toBe(true)
    expect(isTechnisch({ status: 'fout', titel: 'Bestand kan niet worden geopend' })).toBe(true)
    expect(isTechnisch({ status: 'fout', titel: 'Niet op A4-formaat (p. 2)', bron: 'Art. 2.13' })).toBe(false)
    expect(isTechnisch({ status: 'let-op', titel: 'Naam wijkt af', bron: 'Bijlage II, 10.2.2' })).toBe(false)
  })

  it('stelt een bericht op met per bestand wat niet voldoet', () => {
    const t = stelBerichtOp({
      zaaknummer: 'C/09/123 / HA ZA 26-1',
      technisch: [{ status: 'fout', titel: 'Geen PDF/A', bron: 'Art. 2.6, voetnoot 2', bestand: 'EIS - productie 1.pdf' }],
      reglement: [{ status: 'let-op', titel: 'Geen samenvatting gevonden', bron: 'Art. 2.13', bestand: 'dagvaarding.pdf' }],
      metReglement: false,
    })
    expect(t).toContain('Uw indiening in zaak C/09/123 / HA ZA 26-1 voldoet niet')
    expect(t).toContain('- EIS - productie 1.pdf: het bestand is geen pdf/a')
    expect(t).not.toContain('samenvatting')
    const met = stelBerichtOp({ zaaknummer: '', technisch: [], reglement: [{ status: 'let-op', titel: 'Geen samenvatting gevonden', bron: 'Art. 2.13', bestand: 'dagvaarding.pdf' }], metReglement: true })
    expect(met).toContain('Uw indiening is ontvangen en voldoet')
    expect(met).toContain('beoordeelt de rechter')
    expect(met).toContain('dagvaarding.pdf: Geen samenvatting gevonden (Art. 2.13)')
  })

  it('leidt de indienende partij af uit de producties', () => {
    const p = (partij: string) => ({ stuk: {} as never, naam: { partij, nummer: 1, omschrijving: '' } as never })
    expect(waarschijnlijkePartij([p('GED'), p('GED'), p('EIS')])).toBe('GED')
    expect(waarschijnlijkePartij([])).toBe('EIS')
  })
})
