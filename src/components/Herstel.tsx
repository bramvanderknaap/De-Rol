import { useMemo, useState } from 'react'
import { leesProductienaam } from '../lib/bestandsnaam'
import { download, herstelPdf, losNummer, maakZip, MAX_BYTES, nummerProducties, productieNaam, productieoverzicht, schoneNaam, type Herstelde } from '../lib/herstel'
import type { Stuk } from '../lib/types'

// Wat De Rol (nog) niet zelf kan herstellen, met wat je dan zelf doet.
const ZELF: { titel: RegExp; tekst: string }[] = [
  { titel: /^Geen PDF\/A/, tekst: 'Opnieuw opslaan als PDF/A (in Word: Opslaan als, pdf, Opties, "PDF/A-compatibel").' },
  { titel: /tekstlaag|OCR|doorzoekba/i, tekst: 'Laat de scan herkennen (OCR), bijvoorbeeld in Adobe Acrobat.' },
  { titel: /marge|A4|punt|regelafstand|letter/i, tekst: 'Pas de opmaak aan in het Word-bestand en maak opnieuw een pdf.' },
  { titel: /samenvatting|tussenkopjes|toelichting/i, tekst: 'Inhoudelijk: dit blijft aan de advocaat.' },
]

export type Plan = { stuk: Stuk; naam: string; beveiligd: boolean; teGroot: boolean }

function isBeveiligd(s: Stuk) {
  return s.bevindingen.some((b) => b.titel === 'Beveiligd bestand' || b.titel === 'Met wachtwoord beveiligd')
}

export default function Herstel({ stukken, partij, onVervang }: {
  stukken: Stuk[]
  partij: 'EIS' | 'GED'
  onVervang: (oud: Stuk, nieuw: { bestand: File; hersteld: string[] }[]) => void
}) {
  const [hernummer, setHernummer] = useState(false)
  const [vanaf, setVanaf] = useState(1)
  const [volgorde, setVolgorde] = useState<string[] | null>(null)
  const [eigenNaam, setEigenNaam] = useState<Record<string, string>>({})
  const [wachtwoord, setWachtwoord] = useState<Record<string, string>>({})
  const [vraagWachtwoord, setVraagWachtwoord] = useState<Record<string, boolean>>({})
  const [bezig, setBezig] = useState(false)
  const [melding, setMelding] = useState<string | null>(null)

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
      return schoneNaam(s.naam)
    }
    const volgordeStukken = [...klaar.filter((s) => s.soort === 'processtuk'), ...producties]
    return volgordeStukken.map((s) => ({ stuk: s, naam: eigenNaam[s.id] ?? voorstel(s), beveiligd: isBeveiligd(s), teGroot: s.grootte > MAX_BYTES }))
  }, [klaar, producties, nummers, eigenNaam])

  const teDoen = plannen.filter((p) => p.naam !== p.stuk.naam || p.beveiligd || p.teGroot)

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
    for (const p of teDoen) {
      const bytes = new Uint8Array(await p.stuk.bestand.arrayBuffer())
      const r = await herstelPdf(bytes, p.naam, wachtwoord[p.stuk.id] || undefined)
      if (r.soort === 'wachtwoord') { nodig[p.stuk.id] = true; if (r.fout) fouten.push(`${p.stuk.naam}: wachtwoord klopt niet`); continue }
      if (r.soort === 'fout') { fouten.push(`${p.stuk.naam}: ${r.melding}`); continue }
      const wat = [...(p.naam !== p.stuk.naam ? [`hernoemd (was "${p.stuk.naam}")`] : []), ...r.wat]
      onVervang(p.stuk, r.delen.map((d) => ({ bestand: new File([d.bytes as BlobPart], d.naam, { type: 'application/pdf' }), hersteld: wat })))
      gelukt++
    }
    setVraagWachtwoord(nodig)
    // Eigen namen alleen bewaren voor bestanden die nog niet hersteld zijn (bijvoorbeeld wachtend op een wachtwoord).
    setEigenNaam((n) => Object.fromEntries(Object.entries(n).filter(([id]) => nodig[id])))
    const delen = [gelukt ? `${gelukt} bestand${gelukt > 1 ? 'en' : ''} hersteld en opnieuw gecontroleerd.` : '', Object.keys(nodig).length ? 'Vul het wachtwoord in voor de bestanden die erom vragen en klik nog een keer.' : '', ...fouten]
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

  if (!klaar.length) return null

  return (
    <section className="blok herstel" aria-labelledby="herstel-kop">
      <div className="blok-kop">
        <h2 id="herstel-kop">Herstellen</h2>
        <span className="klein">Je originele bestanden blijven ongewijzigd.</span>
      </div>

      <div className="herstel-vak">
        {producties.length > 0 && (
          <div className="herstel-instelling">
            <label className="vink">
              <input type="checkbox" checked={hernummer} onChange={(e) => setHernummer(e.target.checked)} />
              Producties opnieuw doorlopend nummeren
            </label>
            {hernummer && (
              <label className="veld-inline">
                vanaf nummer
                <input type="number" min={1} value={vanaf} onChange={(e) => setVanaf(Math.max(1, Number(e.target.value) || 1))} className="nummer" />
              </label>
            )}
          </div>
        )}

        {teDoen.length > 0 || plannen.some((p) => nummers.has(p.stuk.id)) ? (
          <ul className="herstel-lijst">
            {plannen.filter((p) => teDoen.includes(p) || nummers.has(p.stuk.id)).map((p) => {
              const i = producties.indexOf(p.stuk)
              return (
                <li key={p.stuk.id} className="herstel-regel">
                  <div className="herstel-namen">
                    {p.naam !== p.stuk.naam && <span className="oud">{p.stuk.naam}</span>}
                    <label className="nieuw">
                      <span className="sr">Nieuwe naam voor {p.stuk.naam}</span>
                      <span aria-hidden="true" className="pijl">→</span>
                      <input value={p.naam.replace(/\.pdf$/i, '')} onChange={(e) => setEigenNaam((n) => ({ ...n, [p.stuk.id]: `${e.target.value}.pdf` }))} />
                    </label>
                  </div>
                  <div className="herstel-wat">
                    {p.naam !== p.stuk.naam && <span className="kenmerk">nieuwe naam</span>}
                    {p.beveiligd && <span className="kenmerk">beveiliging eraf</span>}
                    {p.teGroot && <span className="kenmerk">splitsen in delen</span>}
                    {hernummer && i >= 0 && (
                      <span className="schuif">
                        <button className="knop stil klein-knop" onClick={() => schuif(p.stuk.id, -1)} disabled={i === 0} aria-label={`${p.stuk.naam} eerder`}>↑</button>
                        <button className="knop stil klein-knop" onClick={() => schuif(p.stuk.id, 1)} disabled={i === producties.length - 1} aria-label={`${p.stuk.naam} later`}>↓</button>
                      </span>
                    )}
                  </div>
                  {vraagWachtwoord[p.stuk.id] && (
                    <label className="veld-inline wachtwoord">
                      Wachtwoord om dit bestand te openen
                      <input type="password" value={wachtwoord[p.stuk.id] ?? ''} onChange={(e) => setWachtwoord((w) => ({ ...w, [p.stuk.id]: e.target.value }))} />
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="klein">Er is niets dat De Rol automatisch hoeft te herstellen.</p>
        )}

        <div className="herstel-knoppen">
          {teDoen.length > 0 && (
            <button className="knop" onClick={herstel} disabled={bezig}>{bezig ? 'Bezig…' : `Herstel ${teDoen.length} bestand${teDoen.length > 1 ? 'en' : ''}`}</button>
          )}
          <button className={`knop${teDoen.length ? ' stil' : ''}`} onClick={downloadAlles} disabled={bezig || stukken.some((s) => s.bezig)}>Download alles als zip</button>
        </div>
        {melding && <p className="herstel-melding" role="status">{melding}</p>}

        {zelf.length > 0 && (
          <div className="herstel-zelf">
            <p className="b-titel">Nog niet automatisch</p>
            <ul>
              {zelf.map((z) => (
                <li key={z.tekst}><span>{z.tekst}</span> <span className="klein">{z.namen.length === 1 ? z.namen[0] : `${z.namen.length} bestanden`}</span></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
