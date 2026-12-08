import { useMemo, useState } from 'react'
import { leesProductienaam } from '../lib/bestandsnaam'
import { download, herstelPdf, losNummer, omschrijvingUit, maakZip, MAX_BYTES, nummerProducties, productieNaam, productieoverzicht, schoneNaam, type Herstelde } from '../lib/herstel'
import type { Stuk } from '../lib/types'

// Wat De Rol (nog) niet zelf kan herstellen, met wat je dan zelf doet.
const ZELF: { titel: RegExp; tekst: string }[] = [
  { titel: /marge|A4|punt|regelafstand|letter/i, tekst: 'Pas de opmaak aan in het Word-bestand en maak opnieuw een pdf.' },
  { titel: /samenvatting|tussenkopjes|toelichting/i, tekst: 'Inhoudelijk: dit blijft aan de advocaat.' },
]

type Actie = 'naam' | 'beveiliging' | 'pdfa' | 'ocr' | 'grootte'
export type Plan = { stuk: Stuk; naam: string; acties: Actie[] }

const heeft = (s: Stuk, titel: string | RegExp) => s.bevindingen.some((b) => b.status !== 'ok' && (typeof titel === 'string' ? b.titel === titel : titel.test(b.titel)))

const ACTIE_TEKST: Record<Actie, string> = {
  naam: 'nieuwe naam',
  beveiliging: 'beveiliging eraf',
  pdfa: 'PDF/A maken',
  ocr: 'tekst herkennen (OCR)',
  grootte: 'te groot',
}

export default function Herstel({ stukken, partij, woordAangepast, onPartij, onVervang, onWis }: {
  stukken: Stuk[]
  partij: 'EIS' | 'GED'
  woordAangepast?: boolean
  onPartij: (p: 'EIS' | 'GED') => void
  onVervang: (oud: Stuk, nieuw: { bestand: File; hersteld: string[] }[]) => void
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
  const [uitgezet, setUitgezet] = useState<Record<string, Actie[]>>({})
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

  const aan = (p: Plan, a: Actie) => p.acties.includes(a) && !(uitgezet[p.stuk.id] ?? []).includes(a)
  // Beveiliging en grootte moeten altijd: anders weigert Mijn Rechtspraak het bestand.
  const teDoen = plannen.filter((p) => p.acties.some((a) => a === 'beveiliging' || a === 'grootte' || aan(p, a)))
  function wissel(p: Plan, a: Actie) {
    setUitgezet((u) => {
      const lijst = u[p.stuk.id] ?? []
      return { ...u, [p.stuk.id]: lijst.includes(a) ? lijst.filter((x) => x !== a) : [...lijst, a] }
    })
  }

  const zelf = useMemo(() => {
    const uit: { tekst: string; namen: string[] }[] = []
    for (const z of ZELF) {
      const namen = klaar.filter((s) => s.bevindingen.some((b) => (b.status === 'fout' || b.status === 'let-op') && z.titel.test(b.titel))).map((s) => s.naam)
      if (namen.length) uit.push({ tekst: z.tekst, namen })
    }
    return uit
  }, [klaar])

  function schuif(id: string, richting: -1 | 1) {
    const ids = producties.map((p) => p.id)
    const i = ids.indexOf(id)
    const j = i + richting
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setVolgorde(ids)
  }

  async function herstel() {
    setBezig(true)
    setMelding(null)
    const nodig: Record<string, boolean> = {}
    let gelukt = 0
    const fouten: string[] = []
    const { bouwOpnieuw } = await import('../lib/scan')
    for (const p of teDoen) {
      const bytes = new Uint8Array(await p.stuk.bestand.arrayBuffer())
      const naamKort = p.stuk.naam.replace(/\.pdf$/i, '')
      setVoortgang(`Bezig met ${naamKort}…`)
      const r = await herstelPdf(bytes, aan(p, 'naam') ? p.naam : p.stuk.naam, {
        wachtwoord: wachtwoord[p.stuk.id] || undefined,
        pdfa: aan(p, 'pdfa'),
        ocr: aan(p, 'ocr'),
        verklein: p.acties.includes('grootte') && !!verklein[p.stuk.id],
        opbouwen: (b, o) => bouwOpnieuw(b, naamKort, { ...o, voortgang: (i, n) => setVoortgang(`${naamKort}: pagina ${i} van ${n}`) }),
      })
      if (r.soort === 'wachtwoord') { nodig[p.stuk.id] = true; if (r.fout) fouten.push(`${p.stuk.naam}: wachtwoord klopt niet`); continue }
      if (r.soort === 'fout') { fouten.push(`${p.stuk.naam}: ${r.melding}`); continue }
      const wat = [...(aan(p, 'naam') && p.naam !== p.stuk.naam ? [`hernoemd (was "${p.stuk.naam}")`] : []), ...r.wat]
      onVervang(p.stuk, r.delen.map((d) => ({ bestand: new File([d.bytes as BlobPart], d.naam, { type: 'application/pdf' }), hersteld: wat })))
      gelukt++
    }
    setVoortgang(null)
    setVraagWachtwoord(nodig)
    // Eigen namen alleen bewaren voor bestanden die nog niet hersteld zijn (bijvoorbeeld wachtend op een wachtwoord).
    setEigenNaam((n) => Object.fromEntries(Object.entries(n).filter(([id]) => nodig[id])))
    const delen = [gelukt ? `${gelukt} bestand${gelukt > 1 ? 'en' : ''} aangepast en opnieuw gecontroleerd.` : '', Object.keys(nodig).length ? 'Vul het wachtwoord in voor de bestanden die erom vragen en klik nog een keer.' : '', ...fouten]
    setMelding(delen.filter(Boolean).join(' '))
    setBezig(false)
  }

  async function downloadAlles() {
    setBezig(true)
    const bestanden: Herstelde[] = []
    for (const s of stukken) bestanden.push({ naam: s.naam, bytes: new Uint8Array(await s.bestand.arrayBuffer()) })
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

  const bezigControle = stukken.some((s) => s.bezig)
  const nietInOrde = klaar.filter((s) => s.bevindingen.some((b) => b.status === 'fout' || b.status === 'let-op')).length
  const hersteldAantal = klaar.filter((s) => s.hersteld?.length).length
  const titel = bezigControle
    ? `Bezig met controleren (${klaar.length} van ${stukken.length})`
    : teDoen.length
      ? `${nietInOrde} van ${klaar.length} bestanden ${nietInOrde === 1 ? 'voldoet' : 'voldoen'} nog niet`
      : nietInOrde
        ? 'De Rol heeft gedaan wat hij kan'
        : 'Alles voldoet'
  const sub = bezigControle
    ? 'Dit duurt een paar seconden per bestand.'
    : teDoen.length
      ? `De Rol kan ${teDoen.length} ${teDoen.length === 1 ? 'bestand' : 'bestanden'} zelf indieningsklaar maken. Je originelen blijven ongewijzigd.`
      : hersteldAantal
        ? 'Download de aangepaste bestanden in één zip, met het productieoverzicht erbij.'
        : 'Je kunt de bestanden zo indienen, of ze samen downloaden als zip.'

  return (
    <section className="kaart herstel" aria-labelledby="herstel-kop" aria-live="polite">
      <h2 id="herstel-kop" className="kaart-titel">{titel}</h2>
      <p className="kaart-sub">{sub}</p>

      {!bezigControle && (
        <div className="herstel-knoppen">
          {teDoen.length > 0 && (
            <button className="knop groot" onClick={herstel} disabled={bezig}>{bezig ? 'Bezig…' : 'Maak indieningsklaar'}</button>
          )}
          <button className={`knop groot${teDoen.length ? ' stil' : ''}`} onClick={downloadAlles} disabled={bezig}>Download als zip</button>
          <button className="tekstknop" onClick={onWis} disabled={bezig}>Opnieuw beginnen</button>
        </div>
      )}
      {voortgang && <p className="herstel-melding" role="status">{voortgang}</p>}
      {melding && !voortgang && <p className="herstel-melding" role="status">{melding}</p>}

      {plannen.some((p) => vraagWachtwoord[p.stuk.id]) && (
        <div className="wachtwoorden">
          {plannen.filter((p) => vraagWachtwoord[p.stuk.id]).map((p) => (
            <label key={p.stuk.id} className="veld">
              <span>Wachtwoord voor {p.stuk.naam}</span>
              <input type="password" value={wachtwoord[p.stuk.id] ?? ''} onChange={(e) => setWachtwoord((w) => ({ ...w, [p.stuk.id]: e.target.value }))} />
            </label>
          ))}
        </div>
      )}

      {zelf.length > 0 && !bezigControle && (
        <div className="herstel-zelf">
          <p className="zelf-kop">Dit doe je zelf</p>
          <ul>
            {zelf.map((z) => (
              <li key={z.tekst}>{woordAangepast && z.tekst.startsWith('Pas de opmaak') ? 'Open het aangepaste Word-bestand hieronder, sla het op als pdf met de optie PDF/A en sleep die pdf hierin.' : z.tekst} <span className="klein">({z.namen.length === 1 ? z.namen[0] : `${z.namen.length} bestanden`})</span></li>
            ))}
          </ul>
        </div>
      )}

      {!bezigControle && (teDoen.length > 0 || producties.length > 0) && (
        <details className="herstel-details">
          <summary>Bekijk en wijzig wat De Rol doet</summary>
          <div className="herstel-instelling">
            <label className="veld-inline">
              Wij procederen voor
              <select value={partij} onChange={(e) => onPartij(e.target.value as 'EIS' | 'GED')}>
                <option value="EIS">eiser (EIS)</option>
                <option value="GED">gedaagde (GED)</option>
              </select>
            </label>
            {producties.length > 0 && (
              <label className="vink">
                <input type="checkbox" checked={hernummer} onChange={(e) => setHernummer(e.target.checked)} />
                Producties doorlopend nummeren
              </label>
            )}
            {hernummer && (
              <label className="veld-inline">
                vanaf
                <input type="number" min={1} value={vanaf} onChange={(e) => setVanaf(Math.max(1, Number(e.target.value) || 1))} className="nummer" />
              </label>
            )}
          </div>
          <ul className="herstel-lijst">
            {plannen.filter((p) => teDoen.includes(p) || nummers.has(p.stuk.id)).map((p) => {
              const i = producties.indexOf(p.stuk)
              return (
                <li key={p.stuk.id} className="herstel-regel">
                  <div className="herstel-namen">
                    {p.naam !== p.stuk.naam && <span className="oud">{p.stuk.naam}</span>}
                    <label className="nieuw">
                      <span className="sr">Nieuwe naam voor {p.stuk.naam}</span>
                      <input value={p.naam.replace(/\.pdf$/i, '')} onChange={(e) => setEigenNaam((n) => ({ ...n, [p.stuk.id]: `${e.target.value}.pdf` }))} />
                    </label>
                  </div>
                  <div className="herstel-wat">
                    {p.acties.filter((a) => a !== 'grootte' && a !== 'naam').map((a) => (
                      a === 'beveiliging'
                        ? <span key={a} className="kenmerk aan">{ACTIE_TEKST[a]}</span>
                        : <button key={a} className={`kenmerk schakel${aan(p, a) ? ' aan' : ''}`} aria-pressed={aan(p, a)} onClick={() => wissel(p, a)} title={aan(p, a) ? 'Klik om dit over te slaan' : 'Klik om dit wel te doen'}>{ACTIE_TEKST[a]}</button>
                    ))}
                    {p.acties.includes('grootte') && (
                      <select className="kenmerk-keuze" value={verklein[p.stuk.id] ? 'verklein' : 'splits'} onChange={(e) => setVerklein((v) => ({ ...v, [p.stuk.id]: e.target.value === 'verklein' }))} aria-label={`Te groot: ${p.stuk.naam}`}>
                        <option value="splits">te groot: splitsen</option>
                        <option value="verklein">te groot: verkleinen</option>
                      </select>
                    )}
                    {hernummer && i >= 0 && (
                      <span className="schuif">
                        <button className="rondknop" onClick={() => schuif(p.stuk.id, -1)} disabled={i === 0} aria-label={`${p.stuk.naam} eerder`}>↑</button>
                        <button className="rondknop" onClick={() => schuif(p.stuk.id, 1)} disabled={i === producties.length - 1} aria-label={`${p.stuk.naam} later`}>↓</button>
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="klein">PDF/A en tekstherkenning gebeuren op je eigen computer. Lukt PDF/A niet zonder de pagina's te veranderen, dan wordt elke pagina een afbeelding met een doorzoekbare tekstlaag, net als een scan.</p>
        </details>
      )}
    </section>
  )
}
