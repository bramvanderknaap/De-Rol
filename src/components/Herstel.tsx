import { useMemo, useState } from 'react'
import { leesProductienaam } from '../lib/bestandsnaam'
import { download, herstelPdf, losNummer, omschrijvingUit, maakZip, MAX_BYTES, nummerProducties, productieNaam, productieoverzicht, schoneNaam, type Herstelde } from '../lib/herstel'
import type { Stuk } from '../lib/types'
import type { Onderdeel } from '../lib/word'
import { aangepasteNaam, type WoordBestand } from './Stukken'

type Actie = 'naam' | 'beveiliging' | 'pdfa' | 'ocr' | 'grootte'
export type Plan = { stuk: Stuk; naam: string; acties: Actie[] }

const heeft = (s: Stuk, titel: string | RegExp) => s.bevindingen.some((b) => b.status !== 'ok' && (typeof titel === 'string' ? b.titel === titel : titel.test(b.titel)))

// Per aanpassing: wat niet voldoet, en wat De Rol voorstelt.
const PROBLEEM: Record<Actie, string> = {
  naam: 'Bestandsnaam voldoet niet',
  beveiliging: 'Bestand is beveiligd',
  pdfa: 'Geen PDF/A',
  ocr: 'Geen doorzoekbare tekst',
  grootte: 'Groter dan 25 MB',
}
const VOORSTEL: Record<Actie, string> = {
  naam: 'Nieuwe naam',
  beveiliging: 'Beveiliging verwijderen',
  pdfa: 'Omzetten naar PDF/A',
  ocr: 'Tekst herkennen (OCR) en PDF/A maken',
  grootte: '',
}
const VOLGORDE_ACTIE: Actie[] = ['beveiliging', 'naam', 'ocr', 'pdfa', 'grootte']

type Item = { plan: Plan; actie: Actie; key: string }
type WoordItem = { w: WoordBestand; onderdeel: Onderdeel | 'naam'; key: string }

// Opmaak van een Word-bestand (art. 2.13).
const WOORD_PROBLEEM: Record<Onderdeel | 'naam', string> = {
  naam: 'Bestandsnaam voldoet niet',
  pagina: 'Paginaformaat is geen A4',
  marge: 'Marges kleiner dan 2,5 cm',
  letter: 'Lettergrootte kleiner dan 11 punt',
  regel: 'Regelafstand kleiner dan 1',
}
const WOORD_VOORSTEL: Record<Onderdeel | 'naam', string> = {
  naam: 'Nieuwe naam',
  pagina: 'Paginaformaat naar A4',
  marge: 'Marges naar 2,5 cm',
  letter: 'Lopende tekst naar 11 punt (voetnoten blijven zoals ze zijn)',
  regel: 'Regelafstand naar minimaal 1',
}

export default function Herstel({ stukken, woord, partij, onPartij, onVervang, onWoord, onWis }: {
  stukken: Stuk[]
  woord: WoordBestand[]
  partij: 'EIS' | 'GED'
  onPartij: (p: 'EIS' | 'GED') => void
  onVervang: (oud: Stuk, nieuw: { bestand: File; hersteld: string[] }[]) => void
  onWoord: (id: string, onderdelen: (Onderdeel | 'naam')[]) => Promise<void>
  onWis: () => void
}) {
  // null = De Rol kiest zelf: nummeren als de nummering niet klopt.
  const [hernummerKeuze, setHernummer] = useState<boolean | null>(null)
  const [vanaf, setVanaf] = useState(1)
  const [volgorde, setVolgorde] = useState<string[] | null>(null)
  const [eigenNaam, setEigenNaam] = useState<Record<string, string>>({})
  const [wachtwoord, setWachtwoord] = useState<Record<string, string>>({})
  const [vraagWachtwoord, setVraagWachtwoord] = useState<Record<string, boolean>>({})
  const [bezig, setBezig] = useState(false)
  const [melding, setMelding] = useState<string | null>(null)
  const [actief, setActief] = useState<string[]>([])
  const [verklein, setVerklein] = useState<Record<string, boolean>>({})
  const [voortgang, setVoortgang] = useState<string | null>(null)

  const klaar = stukken.filter((s) => !s.bezig)

  // Producties in de volgorde waarin ze genummerd worden: eerst op huidig nummer, dan de rest in volgorde van toevoegen.
  const producties = useMemo(() => {
    const lijst = klaar.filter((s) => s.soort === 'productie')
    const gesorteerd = [...lijst].sort((a, b) => {
      const [na, nb] = [leesProductienaam(a.naam), leesProductienaam(b.naam)]
      return (losNummer(a.naam) ?? 1e9) - (losNummer(b.naam) ?? 1e9) || (na?.deel ?? 0) - (nb?.deel ?? 0)
    })
    if (!volgorde) return gesorteerd
    const plek = new Map(volgorde.map((id, i) => [id, i]))
    return [...gesorteerd].sort((a, b) => (plek.get(a.id) ?? 1e9) - (plek.get(b.id) ?? 1e9))
  }, [klaar, volgorde])

  const nummeringKlopt = useMemo(() => {
    const nrs = producties.map((p) => leesProductienaam(p.naam))
    if (nrs.some((n) => !n || !n.partij.startsWith(partij))) return false
    const uniek = [...new Set(nrs.map((n) => n!.nummer))].sort((a, b) => a - b)
    return uniek.every((n, i) => n === i + 1)
  }, [producties, partij])
  const hernummer = producties.length > 0 && (hernummerKeuze ?? !nummeringKlopt)

  const nummers = useMemo(() => {
    const m = new Map<string, string>()
    if (!hernummer) return m
    for (const u of nummerProducties(producties.map((p) => ({ id: p.id, naam: p.naam })), partij, vanaf)) m.set(u.id, u.naam)
    return m
  }, [hernummer, producties, partij, vanaf])

  const plannen: Plan[] = useMemo(() => {
    const voorstel = (s: Stuk) => {
      if (nummers.has(s.id)) return nummers.get(s.id)!
      const p = s.soort === 'productie' ? leesProductienaam(s.naam) : null
      if (p) return productieNaam(p.partij, p.nummer, p.omschrijving.replace(/\s*\bdeel\s+\d+\b/i, ''), p.deel)
      // Productie met een nummer maar zonder het patroon ("Prod. 3 - scans"): naar het patroon van bijlage II.
      const nr = s.soort === 'productie' ? losNummer(s.naam) : undefined
      if (nr) return productieNaam(partij, nr, omschrijvingUit(s.naam))
      return schoneNaam(s.naam)
    }
    const volgordeStukken = [...klaar.filter((s) => s.soort === 'processtuk'), ...producties]
    return volgordeStukken.map((s) => {
      const naam = eigenNaam[s.id] ?? voorstel(s)
      const acties: Actie[] = []
      if (naam !== s.naam) acties.push('naam')
      if (heeft(s, 'Beveiligd bestand') || heeft(s, 'Met wachtwoord beveiligd')) acties.push('beveiliging')
      // Tekst herkennen maakt van elke pagina een afbeelding: wel voor scans en producties, niet voor een processtuk.
      if (s.soort === 'productie' && heeft(s, 'Weinig of geen doorzoekbare tekst')) acties.push('ocr')
      else if (heeft(s, 'Geen PDF/A')) acties.push('pdfa')
      if (s.grootte > MAX_BYTES) acties.push('grootte')
      return { stuk: s, naam, acties }
    })
  }, [klaar, producties, nummers, eigenNaam, partij])

  // Elke aanpassing is een eigen regel; volgorde: per bestand, beveiliging eerst.
  const items: Item[] = useMemo(() => plannen.flatMap((p) =>
    [...p.acties].sort((a, b) => VOLGORDE_ACTIE.indexOf(a) - VOLGORDE_ACTIE.indexOf(b)).map((actie) => ({ plan: p, actie, key: `${p.stuk.id}:${actie}` }))), [plannen])
  const woordItems: WoordItem[] = useMemo(() => woord.flatMap((w) => (w.bezig || w.fout ? [] : [...(w.nieuweNaam ? ['naam' as const] : []), ...(w.open ?? [])].map((onderdeel) => ({ w, onderdeel, key: `${w.id}:${onderdeel}` })))), [woord])
  const totaal = items.length + woordItems.length

  function schuif(id: string, richting: -1 | 1) {
    const ids = producties.map((p) => p.id)
    const i = ids.indexOf(id)
    const j = i + richting
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setVolgorde(ids)
  }

  // Voert de gekozen aanpassingen uit, per bestand in één keer. Beveiliging gaat altijd mee: een beveiligd bestand kan anders niet worden aangepast.
  async function accepteer(gekozen: Item[], woordGekozen: WoordItem[] = []) {
    setBezig(true)
    setMelding(null)
    const perWoord = new Map<string, (Onderdeel | 'naam')[]>()
    for (const it of woordGekozen) perWoord.set(it.w.id, [...(perWoord.get(it.w.id) ?? []), it.onderdeel])
    for (const [id, onderdelen] of perWoord) {
      setActief(onderdelen.map((o) => `${id}:${o}`))
      await onWoord(id, onderdelen)
    }
    const perStuk = new Map<string, { plan: Plan; acties: Set<Actie> }>()
    for (const it of gekozen) {
      const r = perStuk.get(it.plan.stuk.id) ?? { plan: it.plan, acties: new Set<Actie>() }
      r.acties.add(it.actie)
      perStuk.set(it.plan.stuk.id, r)
    }
    const nodig: Record<string, boolean> = {}
    let gelukt = 0
    const fouten: string[] = []
    const { bouwOpnieuw } = await import('../lib/scan')
    for (const { plan: p, acties } of perStuk.values()) {
      setActief([...acties].map((a) => `${p.stuk.id}:${a}`))
      const bytes = new Uint8Array(await p.stuk.bestand.arrayBuffer())
      const naamKort = p.stuk.naam.replace(/\.pdf$/i, '')
      setVoortgang(`Bezig met ${naamKort}…`)
      const groot = acties.has('grootte')
      const r = await herstelPdf(bytes, acties.has('naam') ? p.naam : p.stuk.naam, {
        wachtwoord: wachtwoord[p.stuk.id] || undefined,
        pdfa: acties.has('pdfa'),
        ocr: acties.has('ocr'),
        verklein: groot && !!verklein[p.stuk.id],
        // Niet gevraagd om te splitsen: dan ook niet splitsen.
        grens: groot ? undefined : Number.POSITIVE_INFINITY,
        opbouwen: (b, o) => bouwOpnieuw(b, naamKort, { ...o, voortgang: (i, n) => setVoortgang(`${naamKort}: pagina ${i} van ${n}`) }),
      })
      if (r.soort === 'wachtwoord') { nodig[p.stuk.id] = true; if (r.fout) fouten.push(`${p.stuk.naam}: wachtwoord klopt niet`); continue }
      if (r.soort === 'fout') { fouten.push(`${p.stuk.naam}: ${r.melding}`); continue }
      const wat = [...(acties.has('naam') && p.naam !== p.stuk.naam ? [`hernoemd (was "${p.stuk.naam}")`] : []), ...r.wat]
      onVervang(p.stuk, r.delen.map((d) => ({ bestand: new File([d.bytes as BlobPart], d.naam, { type: 'application/pdf' }), hersteld: wat })))
      gelukt++
    }
    setActief([])
    setVoortgang(null)
    setVraagWachtwoord(nodig)
    setEigenNaam((n) => Object.fromEntries(Object.entries(n).filter(([id]) => !perStuk.has(id) || nodig[id])))
    gelukt += perWoord.size
    const delen = [gelukt ? `${gelukt === 1 ? 'Aanpassing' : 'Aanpassingen'} doorgevoerd; ${gelukt === 1 ? 'het bestand is' : 'de bestanden zijn'} opnieuw gecontroleerd.` : '', Object.keys(nodig).length ? 'Vul het wachtwoord in en klik nog een keer op Accepteren.' : '', ...fouten]
    setMelding(delen.filter(Boolean).join(' '))
    setBezig(false)
  }

  async function downloadAlles() {
    setBezig(true)
    const bestanden: Herstelde[] = []
    for (const s of stukken) bestanden.push({ naam: s.naam, bytes: new Uint8Array(await s.bestand.arrayBuffer()) })
    for (const w of woord) if (w.bytes && w.aangepast.length) bestanden.push({ naam: aangepasteNaam(w.naam), bytes: w.bytes })
    // Eén regel per productie; delen samen, met opgetelde pagina's.
    const rijen = new Map<number, { nummer: number; omschrijving: string; paginas?: number }>()
    for (const s of producties) {
      const n = leesProductienaam(s.naam)
      if (!n || !n.partij.startsWith(partij)) continue
      const rij = rijen.get(n.nummer)
      if (rij) { if (rij.paginas !== undefined && s.paginas !== undefined) rij.paginas += s.paginas; continue }
      rijen.set(n.nummer, { nummer: n.nummer, omschrijving: n.omschrijving.replace(/\s*\bdeel\s+\d+\b/i, ''), paginas: s.paginas })
    }
    if (rijen.size) {
      const tekst = productieoverzicht(partij, [...rijen.values()].sort((a, b) => a.nummer - b.nummer))
      bestanden.push({ naam: 'Productieoverzicht.txt', bytes: new TextEncoder().encode(tekst) })
    }
    download(await maakZip(bestanden), 'Stukken De Rol.zip')
    setBezig(false)
  }

  const bezigControle = stukken.some((s) => s.bezig) || woord.some((w) => w.bezig)
  const overig = klaar.reduce((n, s) => n + s.bevindingen.filter((b) => b.status === 'fout' || b.status === 'let-op').length, 0)
  const aangepast = klaar.some((s) => s.hersteld?.length) || woord.some((w) => w.aangepast.length)

  return (
    <section className="kaart herstel" aria-labelledby="herstel-kop" aria-live="polite">
      {bezigControle ? (
        <>
          <h2 id="herstel-kop" className="kaart-titel">Bezig met controleren ({klaar.length + woord.filter((w) => !w.bezig).length} van {stukken.length + woord.length})</h2>
          <p className="kaart-sub">Dit duurt een paar seconden per bestand.</p>
        </>
      ) : totaal > 0 ? (
        <>
          <div className="aanp-kop">
            <div>
              <h2 id="herstel-kop" className="kaart-titel">Voorgestelde aanpassingen <span className="aantal">{totaal}</span></h2>
              <p className="kaart-sub">Dit voldoet niet aan het procesreglement. Accepteer de aanpassingen een voor een of allemaal tegelijk. Je originelen blijven ongewijzigd.</p>
            </div>
            <button className="knop groot" onClick={() => accepteer(items, woordItems)} disabled={bezig} title={`Accepteer alle ${totaal} aanpassingen`}>{bezig && actief.length > 1 ? 'Bezig…' : 'Pls fix!'}<span className="sr"> Accepteer alle {totaal} aanpassingen</span></button>
          </div>

          {producties.length > 0 && items.some((it) => it.actie === 'naam') && (
            <div className="herstel-instelling">
              <label className="veld-inline">
                Wij procederen voor
                <select value={partij} onChange={(e) => onPartij(e.target.value as 'EIS' | 'GED')}>
                  <option value="EIS">eiser (EIS)</option>
                  <option value="GED">gedaagde (GED)</option>
                </select>
              </label>
              <label className="vink">
                <input type="checkbox" checked={hernummer} onChange={(e) => setHernummer(e.target.checked)} />
                Producties doorlopend nummeren
              </label>
              {hernummer && (
                <label className="veld-inline">
                  vanaf
                  <input type="number" min={1} value={vanaf} onChange={(e) => setVanaf(Math.max(1, Number(e.target.value) || 1))} className="nummer" />
                </label>
              )}
            </div>
          )}

          <ul className="aanp-lijst">
            {woordItems.map((it) => (
              <li key={it.key} className="aanp">
                <div className="aanp-tekst">
                  <p className="aanp-probleem"><span className="stip fout" aria-hidden="true" />{WOORD_PROBLEEM[it.onderdeel]}</p>
                  <p className="aanp-bestand">{it.w.naam}</p>
                  <div className="aanp-voorstel"><span>{it.onderdeel === 'naam' ? <>Wordt <strong>{it.w.nieuweNaam}</strong></> : WOORD_VOORSTEL[it.onderdeel]}</span></div>
                </div>
                <button className="knop stil klein" onClick={() => accepteer([], [it])} disabled={bezig}>{actief.includes(it.key) ? 'Bezig…' : 'Accepteren'}</button>
              </li>
            ))}
            {items.map((it) => {
              const p = it.plan
              const i = producties.indexOf(p.stuk)
              const loopt = actief.includes(it.key)
              return (
                <li key={it.key} className="aanp">
                  <div className="aanp-tekst">
                    <p className="aanp-probleem"><span className="stip fout" aria-hidden="true" />{PROBLEEM[it.actie]}</p>
                    <p className="aanp-bestand">{p.stuk.naam}</p>
                    <div className="aanp-voorstel">
                      {it.actie === 'naam' ? (
                        <label className="aanp-naam">
                          <span>Wordt</span>
                          <input value={p.naam.replace(/\.pdf$/i, '')} onChange={(e) => setEigenNaam((n) => ({ ...n, [p.stuk.id]: `${e.target.value}.pdf` }))} aria-label={`Nieuwe naam voor ${p.stuk.naam}`} />
                          {hernummer && i >= 0 && (
                            <span className="schuif">
                              <button className="rondknop" onClick={() => schuif(p.stuk.id, -1)} disabled={i === 0} aria-label={`${p.stuk.naam} eerder`}>↑</button>
                              <button className="rondknop" onClick={() => schuif(p.stuk.id, 1)} disabled={i === producties.length - 1} aria-label={`${p.stuk.naam} later`}>↓</button>
                            </span>
                          )}
                        </label>
                      ) : it.actie === 'grootte' ? (
                        <select value={verklein[p.stuk.id] ? 'verklein' : 'splits'} onChange={(e) => setVerklein((v) => ({ ...v, [p.stuk.id]: e.target.value === 'verklein' }))} aria-label={`Te groot: ${p.stuk.naam}`}>
                          <option value="splits">Splitsen in delen onder 25 MB</option>
                          <option value="verklein">Verkleinen (afbeeldingen lichter maken)</option>
                        </select>
                      ) : (
                        <span>{VOORSTEL[it.actie]}</span>
                      )}
                    </div>
                    {it.actie === 'beveiliging' && vraagWachtwoord[p.stuk.id] && (
                      <label className="veld aanp-wachtwoord">
                        <span>Wachtwoord</span>
                        <input type="password" value={wachtwoord[p.stuk.id] ?? ''} onChange={(e) => setWachtwoord((w) => ({ ...w, [p.stuk.id]: e.target.value }))} />
                      </label>
                    )}
                  </div>
                  <button className="knop stil klein" onClick={() => accepteer([it])} disabled={bezig}>{loopt ? 'Bezig…' : 'Accepteren'}</button>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <>
          <h2 id="herstel-kop" className="kaart-titel">{aangepast ? 'Alle aanpassingen zijn doorgevoerd' : 'Geen aanpassingen nodig'}</h2>
          <p className="kaart-sub">Download de bestanden in één zip, met het productieoverzicht erbij.</p>
        </>
      )}

      {voortgang && <p className="herstel-melding" role="status">{voortgang}</p>}
      {melding && !voortgang && <p className="herstel-melding" role="status">{melding}</p>}

      {!bezigControle && (
        <div className="herstel-knoppen">
          <button className={`knop${totaal ? ' stil' : ' groot'}`} onClick={downloadAlles} disabled={bezig}>Download als zip</button>
          <button className="tekstknop" onClick={onWis} disabled={bezig}>Opnieuw beginnen</button>
          {overig > 0 && <span className="klein aanp-overig">Overige punten, zoals opmaak, zie je per bestand hieronder.</span>}
        </div>
      )}
    </section>
  )
}
