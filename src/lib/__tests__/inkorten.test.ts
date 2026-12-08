import { describe, expect, it } from 'vitest'
import { maakTekst, pasToe, verschil, woorden, zoek } from '../inkorten'

const TEKST = 'Eiser stelt dat gedaagde tekort is geschoten. Zoals hiervoor al is gesteld, is gedaagde tekort geschoten in de nakoming. Eiser biedt bewijs aan van zijn stellingen.'

describe('inkorten', () => {
  it('maakt één doorlopende tekst en plakt afgebroken woorden', () => {
    expect(maakTekst(['Eiser vor-\n', 'dert  betaling\n\n'])).toBe('Eiser vordert betaling')
    expect(woorden('een  twee\ndrie')).toBe(3)
  })

  it('vindt voorstellen letterlijk terug en laat de rest vallen', () => {
    const { gevonden, nietGevonden } = zoek(TEKST, [
      { origineel: 'Zoals hiervoor al is gesteld, is gedaagde', voorstel: 'Gedaagde is', reden: 'herhaling' },
      { origineel: 'staat nergens in de tekst', voorstel: '', reden: 'x' },
      { origineel: 'gedaagde tekort', voorstel: 'gedaagde tekort', reden: 'gelijk' },
    ])
    expect(gevonden).toHaveLength(1)
    expect(gevonden[0].begin).toBe(TEKST.indexOf('Zoals'))
    expect(nietGevonden).toHaveLength(1)
  })

  it('weigert overlappende voorstellen', () => {
    const { gevonden, nietGevonden } = zoek(TEKST, [
      { origineel: 'Zoals hiervoor al is gesteld,', voorstel: '', reden: 'a' },
      { origineel: 'al is gesteld, is gedaagde', voorstel: 'is gedaagde', reden: 'b' },
    ])
    expect(gevonden).toHaveLength(1)
    expect(nietGevonden).toHaveLength(1)
  })

  it('past alleen de gekozen voorstellen toe', () => {
    const { gevonden } = zoek(TEKST, [
      { origineel: 'Zoals hiervoor al is gesteld, is gedaagde', voorstel: 'Gedaagde is', reden: 'herhaling' },
      { origineel: ' van zijn stellingen', voorstel: '', reden: 'overbodig' },
    ])
    expect(pasToe(TEKST, gevonden, new Set())).toBe(TEKST)
    expect(pasToe(TEKST, gevonden, new Set([0, 1]))).toBe('Eiser stelt dat gedaagde tekort is geschoten. Gedaagde is tekort geschoten in de nakoming. Eiser biedt bewijs aan.')
  })

  it('toont het verschil per woord', () => {
    const v = verschil('is gedaagde zeer ernstig tekort geschoten', 'is gedaagde tekort geschoten')
    expect(v.filter((s) => s.soort === 'weg').map((s) => s.tekst.trim()).join(' ')).toBe('zeer ernstig')
    expect(v.some((s) => s.soort === 'erbij')).toBe(false)
  })
})
