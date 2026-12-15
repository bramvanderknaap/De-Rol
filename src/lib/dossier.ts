import { controleerNummering, leesProductienaam, type Productienaam } from './bestandsnaam'
import { genoemdeProducties } from './verwijzingen'
import type { Bevinding, Status, Stuk } from './types'

export const VOLGORDE: Record<Status, number> = { fout: 0, 'let-op': 1, info: 2, ok: 3 }

export function ergste(b: Bevinding[]): Status {
  return b.reduce<Status>((s, x) => (VOLGORDE[x.status] < VOLGORDE[s] ? x.status : s), 'ok')
}

export type Productie = { stuk: Stuk; naam: Productienaam | null }

// Producties op partij, nummer en deel.
export function sorteerProducties(stukken: Stuk[]): Productie[] {
  return stukken
    .filter((s) => s.soort === 'productie')
    .map((s) => ({ stuk: s, naam: leesProductienaam(s.naam) }))
    .sort((a, b) => (a.naam?.partij ?? 'ZZZ').localeCompare(b.naam?.partij ?? 'ZZZ') || (a.naam?.nummer ?? 1e9) - (b.naam?.nummer ?? 1e9) || (a.naam?.deel ?? 0) - (b.naam?.deel ?? 0))
}

// De partij die de meeste producties heeft ingediend, voor als niemand het heeft ingesteld (griffie).
export function waarschijnlijkePartij(producties: Productie[]): 'EIS' | 'GED' {
  const eis = producties.filter((p) => p.naam?.partij.startsWith('EIS')).length
  const ged = producties.filter((p) => p.naam?.partij.startsWith('GED')).length
  return ged > eis ? 'GED' : 'EIS'
}

// Dossiercontroles: nummering (art. 2.14) en verwijzingen in de processtukken.
export function dossierBevindingen(stukken: Stuk[], partij: 'EIS' | 'GED'): Bevinding[] {
  const producties = sorteerProducties(stukken)
  const processtukken = stukken.filter((s) => s.soort === 'processtuk')
  const uit: Bevinding[] = []
  const namen = producties.flatMap((p) => (p.naam ? [p.naam] : []))
  for (const n of controleerNummering(namen)) {
    if (n.dubbel.length) uit.push({ status: 'fout', titel: `${n.partij}: productienummer dubbel (${n.dubbel.join(', ')})`, uitleg: 'Iedere partij hanteert een eigen doorlopende nummering.', bron: 'Art. 2.14' })
    if (n.ontbreekt.length) uit.push({ status: 'let-op', titel: `${n.partij}: nummer ${n.ontbreekt.join(', ')} ontbreekt`, uitleg: `De nummering loopt tot ${n.hoogste}. Als deze producties eerder zijn ingediend, is dit in orde.`, bron: 'Art. 2.14' })
    if (!n.dubbel.length && !n.ontbreekt.length) uit.push({ status: 'ok', titel: `${n.partij}: producties 1 tot en met ${n.hoogste} doorlopend genummerd`, bron: 'Art. 2.14' })
  }
  const eigen = new Set(namen.filter((n) => n.partij.startsWith(partij)).map((n) => n.nummer))
  const klaar = processtukken.filter((p) => !p.bezig && p.tekstPerPagina)
  if (klaar.length && producties.length) {
    const genoemd = new Set<number>()
    for (const p of klaar) for (const n of genoemdeProducties(p.tekstPerPagina!.join('\n'))) genoemd.add(n)
    const nietBij = [...genoemd].filter((n) => !eigen.has(n)).sort((a, b) => a - b)
    const nietGenoemd = [...eigen].filter((n) => !genoemd.has(n)).sort((a, b) => a - b)
    if (nietBij.length) uit.push({ status: 'let-op', titel: `Genoemd maar niet bijgevoegd: productie ${nietBij.join(', ')}`, uitleg: `Het processtuk noemt deze nummers, maar ze zitten niet bij de producties van ${partij === 'EIS' ? 'eiser' : 'gedaagde'}. Het kan gaan om eerder ingediende producties of producties van de wederpartij.`, bron: 'Art. 2.14' })
    if (nietGenoemd.length) uit.push({ status: 'let-op', titel: `Bijgevoegd maar niet genoemd: productie ${nietGenoemd.join(', ')}`, uitleg: 'In het processtuk worden het nummer en de relevante passages van elke productie aangeduid.', bron: 'Art. 2.14' })
    if (!nietBij.length && !nietGenoemd.length && eigen.size) uit.push({ status: 'ok', titel: 'Elke productie wordt in het processtuk genoemd', bron: 'Art. 2.14' })
  }
  const zonderPatroon = producties.filter((p) => !p.naam).length
  if (zonderPatroon) uit.push({ status: 'let-op', titel: `${zonderPatroon} productie${zonderPatroon > 1 ? 's' : ''} zonder herkenbaar nummer`, uitleg: 'Die tellen niet mee in de nummering en het overzicht. Geef ze een naam als "EIS – productie 1 – koopovereenkomst".', bron: 'Bijlage II, 10.2.2' })
  return uit.sort((a, b) => VOLGORDE[a.status] - VOLGORDE[b.status])
}

// Technische eisen van Mijn Rechtspraak (bestandsvorm, grootte, beveiliging, naam, tekstlaag).
// Alles wat niet op het procesreglement over opmaak en producties steunt, hoort hierbij.
export function isTechnisch(b: Bevinding): boolean {
  if (!b.bron) return true
  return b.bron.startsWith('Rechtspraak') || b.bron.startsWith('Art. 2.6')
}
