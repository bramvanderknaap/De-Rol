import { useCallback, useMemo, useRef, useState } from 'react'
import { controleerBestandsnaam, lijktProductie } from '../lib/bestandsnaam'
import { dossierBevindingen, ergste, isTechnisch, sorteerProducties, VOLGORDE, waarschijnlijkePartij } from '../lib/dossier'
import { pakUit } from '../lib/uitpakken'
import type { Bevinding, Stuk } from '../lib/types'

// Griffie: een indiening controleren zoals die binnenkomt. De Rol past hier niets aan;
// hij zegt of de stukken verwerkt kunnen worden en stelt zo nodig een bericht aan de indiener op.

type Punt = Bevinding & { bestand?: string }

let teller = 0

function mb(bytes: number) {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} kB`
  return `${(bytes / 1000 / 1000).toFixed(1).replace('.', ',')} MB`
}

// Hoe een punt in het bericht aan de indiener staat: kort, zonder interne verwijzingen.
function berichtTekst(b: Bevinding): string {
  if (b.titel.startsWith('Te groot')) return `${b.titel.replace('Te groot: ', 'het bestand is ')}; het maximum is 25 MB per bestand`
  if (b.titel === 'Geen PDF/A') return 'het bestand is geen pdf/a'
  if (b.titel === 'Geen pdf-bestand') return 'dit is geen pdf-bestand; alleen pdf/a wordt geaccepteerd'
  if (b.titel === 'Beveiligd bestand' || b.titel === 'Met wachtwoord beveiligd') return 'het bestand is beveiligd'
  if (b.titel === 'Bestand kan niet worden geopend') return 'het bestand kan niet worden geopend'
  if (b.titel === 'Letters met accent in de naam') return 'de bestandsnaam bevat letters met een accent'
  if (b.titel === 'Symbolen in de naam') return 'de bestandsnaam bevat niet-toegestane tekens'
  if (b.titel === 'Verminkte tekens in de naam') return 'de bestandsnaam bevat onleesbare tekens'
  return b.titel.charAt(0).toLowerCase() + b.titel.slice(1)
}

// Punten per bestand, in de volgorde waarin de bestanden voorkomen; punten over het hele dossier achteraan.
function perBestand(punten: Punt[]): [string | undefined, Punt[]][] {
  const m = new Map<string | undefined, Punt[]>()
  for (const p of [...punten.filter((x) => x.bestand), ...punten.filter((x) => !x.bestand)]) m.set(p.bestand, [...(m.get(p.bestand) ?? []), p])
  return [...m]
}

export function stelBerichtOp(opts: { zaaknummer: string; technisch: Punt[]; reglement: Punt[]; metReglement: boolean }): string {
  const { zaaknummer, technisch, reglement, metReglement } = opts
  const zaak = zaaknummer.trim() ? ` in zaak ${zaaknummer.trim()}` : ''
  const regels: string[] = ['Geachte heer/mevrouw,', '']
  if (technisch.length) {
    regels.push(`Uw indiening${zaak} voldoet niet aan de eisen voor digitaal indienen via Mijn Rechtspraak:`, '')
    for (const [bestand, punten] of perBestand(technisch)) regels.push(`- ${bestand ? `${bestand}: ` : ''}${punten.map(berichtTekst).join('; ')}`)
    regels.push('', 'Wij verzoeken u de stukken opnieuw in te dienen in een vorm die aan deze eisen voldoet. De eisen staan op rechtspraak.nl, onder Digitaal procederen dagvaardingszaken handel.')
  } else {
    regels.push(`Uw indiening${zaak} is ontvangen en voldoet aan de eisen voor digitaal indienen via Mijn Rechtspraak.`)
  }
  if (metReglement && reglement.length) {
    regels.push('', 'Ter informatie: bij de controle vielen de volgende punten uit het Landelijk procesreglement civiele dagvaardingszaken op. Of dit gevolgen heeft, beoordeelt de rechter.', '')
    for (const [bestand, punten] of perBestand(reglement)) regels.push(`- ${bestand ? `${bestand}: ` : ''}${punten.map((p) => p.titel).join('; ')} (${[...new Set(punten.map((p) => p.bron))].join(', ')})`)
  }
  regels.push('', 'Met vriendelijke groet,', '', 'Griffie')
  return regels.join('\n')
}

export default function Griffie() {
  const [stukken, setStukken] = useState<Stuk[]>([])
  const [zaaknummer, setZaaknummer] = useState('')
  const [slepen, setSlepen] = useState(false)
  const [metReglement, setMetReglement] = useState(false)
  const [eigenTekst, setEigenTekst] = useState<string | null>(null)
  const [gekopieerd, setGekopieerd] = useState(false)
  const invoer = useRef<HTMLInputElement>(null)

  const verwerk = useCallback(async (stuk: Stuk) => {
    const naam = controleerBestandsnaam(stuk.naam)
    if (!/\.pdf$/i.test(stuk.naam)) {
      setStukken((l) => l.map((s) => (s.id === stuk.id ? { ...s, bezig: false, bevindingen: naam } : s)))
      return
    }
    try {
      const { analyseer } = await import('../lib/analyse')
      const a = await analyseer(stuk.bestand, stuk.soort)
      setStukken((l) => l.map((s) => (s.id === stuk.id ? { ...s, bezig: false, paginas: a.paginas, tekstPerPagina: a.tekstPerPagina, bevindingen: [...naam, ...a.bevindingen] } : s)))
    } catch {
      setStukken((l) => l.map((s) => (s.id === stuk.id ? { ...s, bezig: false, bevindingen: [...naam, { status: 'fout', titel: 'Bestand kan niet worden geopend' }] } : s)))
    }
  }, [])

  async function voegToe(lijst: FileList | null) {
    if (!lijst?.length) return
    setEigenTekst(null)
    const { alle, overgeslagen } = await pakUit([...lijst])
    // Ook wat geen pdf of Word is, hoort bij de indiening: dat meldt de griffie juist terug.
    const bestanden = [...alle, ...overgeslagen.map((n) => new File([], n))]
    const nieuw: Stuk[] = bestanden.map((f) => ({
      id: `g${++teller}`, bestand: f, naam: f.name, grootte: f.size,
      soort: lijktProductie(f.name) ? 'productie' : 'processtuk', bezig: true, bevindingen: [],
    }))
    setStukken((oud) => [...oud, ...nieuw])
    nieuw.forEach(verwerk)
  }

  function opnieuw() {
    setStukken([]); setZaaknummer(''); setEigenTekst(null); setMetReglement(false)
  }

  const bezig = stukken.some((s) => s.bezig)
  const volgorde = useMemo(() => {
    const producties = sorteerProducties(stukken).map((p) => p.stuk)
    return [...stukken.filter((s) => s.soort === 'processtuk'), ...producties]
  }, [stukken])

  const { technisch, reglement, aandacht } = useMemo(() => {
    const t: Punt[] = []
    const r: Punt[] = []
    const a: Punt[] = []
    for (const s of volgorde) {
      for (const b of s.bevindingen) {
        if (b.status !== 'fout' && b.status !== 'let-op') continue
        const p = { ...b, bestand: s.naam }
        if (!isTechnisch(b)) r.push(p)
        else if (b.status === 'fout') t.push(p)
        else a.push(p)
      }
    }
    if (!bezig) {
      const partij = waarschijnlijkePartij(sorteerProducties(stukken))
      const zonderNummer = sorteerProducties(stukken).some((p) => !p.naam)
      for (const b of dossierBevindingen(stukken, partij)) {
        if (b.status !== 'fout' && b.status !== 'let-op') continue
        // Zonder herkenbare productienummers zeggen de nummer- en verwijzingscontroles weinig; de naam staat al per bestand.
        if (zonderNummer && (b.titel.startsWith('Genoemd maar') || b.titel.startsWith('Bijgevoegd maar') || b.titel.includes('zonder herkenbaar nummer'))) continue
        r.push(b)
      }
    }
    r.sort((x, y) => VOLGORDE[x.status] - VOLGORDE[y.status])
    return { technisch: t, reglement: r, aandacht: a }
  }, [volgorde, stukken, bezig])

  const tekst = eigenTekst ?? stelBerichtOp({ zaaknummer, technisch, reglement, metReglement })

  async function kopieer() {
    await navigator.clipboard.writeText(tekst)
    setGekopieerd(true)
    setTimeout(() => setGekopieerd(false), 2000)
  }

  const klaar = volgorde.filter((s) => !s.bezig).length
  const terug = technisch.length > 0

  return (
    <div className="stukken griffie">
      <section className="intro">
        <h1>Inkomende stukken</h1>
        <p className="lead">Sleep een indiening hierheen. De Rol controleert of de stukken voldoen aan de eisen van Mijn Rechtspraak en het procesreglement, en stelt zo nodig een bericht aan de indiener op. Er wordt niets aangepast en niets verstuurd.</p>
      </section>

      {stukken.length > 0 && (
        <label className="veld zaaknummer">
          <span>Zaaknummer (voor het bericht)</span>
          <input value={zaaknummer} onChange={(e) => { setZaaknummer(e.target.value); setEigenTekst(null) }} placeholder="C/09/123456 / HA ZA 26-123" />
        </label>
      )}

      <div
        className={`neerzet${slepen ? ' actief' : ''}${stukken.length ? ' compact' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSlepen(true) }}
        onDragLeave={() => setSlepen(false)}
        onDrop={(e) => { e.preventDefault(); setSlepen(false); voegToe(e.dataTransfer.files) }}
      >
        <input ref={invoer} type="file" multiple hidden onChange={(e) => { voegToe(e.target.files); e.target.value = '' }} />
        <svg className="neerzet-icoon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" /><path d="M4.5 14.5v3A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5v-3" /></svg>
        <div className="neerzet-tekst">
          <p className="neerzet-titel">{stukken.length ? 'Meer bestanden van deze indiening' : 'Sleep een indiening hierheen'}</p>
          <p className="neerzet-sub">Losse bestanden of een zip. Alles blijft op deze computer.</p>
        </div>
        <button className="knop" onClick={() => invoer.current?.click()}>Kies bestanden</button>
      </div>

      {stukken.length === 0 && (
        <ol className="stappen">
          <li><span className="stap-nr">1</span><div><p className="stap-titel">Controleren</p><p>Pdf/a, 25 MB, beveiliging, bestandsnaam en tekstlaag. Daarnaast opmaak en producties volgens het procesreglement.</p></div></li>
          <li><span className="stap-nr">2</span><div><p className="stap-titel">Oordeel</p><p>Verwerken, of terugsturen omdat de indiening niet voldoet aan de eisen van Mijn Rechtspraak.</p></div></li>
          <li><span className="stap-nr">3</span><div><p className="stap-titel">Bericht aan de indiener</p><p>Een kant-en-klaar bericht met per bestand wat er mis is. Je past het aan en kopieert het.</p></div></li>
        </ol>
      )}

      {stukken.length > 0 && (
        <section className={`kaart oordeel ${bezig ? 'bezig' : terug ? 'fout' : 'ok'}`} aria-live="polite" aria-labelledby="oordeel-kop">
          {bezig ? (
            <>
              <h2 id="oordeel-kop" className="kaart-titel">Bezig met controleren ({klaar} van {volgorde.length})</h2>
              <p className="kaart-sub">Dit duurt een paar seconden per bestand.</p>
            </>
          ) : terug ? (
            <>
              <h2 id="oordeel-kop" className="kaart-titel"><span className="stip fout" aria-hidden="true" />Terugsturen naar de indiener</h2>
              <p className="kaart-sub">{technisch.length === 1 ? 'Eén punt voldoet' : `${technisch.length} punten voldoen`} niet aan de eisen van Mijn Rechtspraak. Het bericht hieronder staat klaar.</p>
            </>
          ) : (
            <>
              <h2 id="oordeel-kop" className="kaart-titel"><span className="stip ok" aria-hidden="true" />Kan worden verwerkt</h2>
              <p className="kaart-sub">
                {volgorde.length} {volgorde.length === 1 ? 'bestand voldoet' : 'bestanden voldoen'} aan de eisen van Mijn Rechtspraak die De Rol controleert.
                {reglement.length > 0 && ` ${reglement.length === 1 ? 'Eén punt' : `${reglement.length} punten`} uit het procesreglement ter beoordeling van de rechter.`}
              </p>
            </>
          )}

          {!bezig && (
            <div className="oordeel-groepen">
              <Groep id="eisen" titel="Eisen Mijn Rechtspraak" leeg="Geen problemen gevonden." punten={[...technisch, ...aandacht]} />
              <Groep id="reglement" titel="Procesreglement" sub="Ter beoordeling van de rechter, niet van de griffie." leeg="Geen opmerkingen." punten={reglement} />
            </div>
          )}

          <div className="herstel-knoppen">
            <button className="tekstknop" onClick={opnieuw}>Volgende indiening</button>
          </div>
        </section>
      )}

      {stukken.length > 0 && !bezig && (
        <section className="blok bericht" aria-labelledby="bericht-kop">
          <div className="blok-kop">
            <h2 id="bericht-kop">Bericht aan de indiener</h2>
            {eigenTekst !== null && <button className="tekstknop" onClick={() => setEigenTekst(null)}>Opnieuw opstellen</button>}
          </div>
          <label className="sr" htmlFor="bericht-tekst">Tekst van het bericht</label>
          <textarea id="bericht-tekst" value={tekst} onChange={(e) => setEigenTekst(e.target.value)} rows={Math.min(32, tekst.split('\n').length + Math.ceil(tekst.length / 110))} />
          <div className="bericht-acties">
            {reglement.length > 0 && (
              <label className="vink">
                <input type="checkbox" checked={metReglement} onChange={(e) => { setMetReglement(e.target.checked); setEigenTekst(null) }} />
                Ook de punten uit het procesreglement noemen
              </label>
            )}
            <button className="knop" onClick={kopieer}>{gekopieerd ? 'Gekopieerd' : 'Kopieer bericht'}</button>
          </div>
        </section>
      )}

      {stukken.length > 0 && (
        <section className="blok" aria-labelledby="griffie-bestanden">
          <div className="blok-kop">
            <h2 id="griffie-bestanden">Bestanden in deze indiening</h2>
            <span className="klein">{volgorde.length}</span>
          </div>
          <ul className="lijst">
            {volgorde.map((s) => {
              const punten = s.bevindingen.filter((b) => b.status === 'fout' || b.status === 'let-op').length
              const st = s.bezig ? 'bezig' : ergste(s.bevindingen.filter(isTechnisch)) === 'fout' ? 'fout' : punten ? 'let-op' : 'ok'
              return (
                <li key={s.id} className="regel">
                  <span className={`stip ${st}`} aria-hidden="true" />
                  <div className="regel-tekst">
                    <p className="regel-naam">{s.naam}</p>
                    <p className="regel-sub">{s.bezig ? 'Bezig met controleren…' : [s.soort === 'processtuk' ? 'Processtuk' : 'Productie', s.paginas ? `${s.paginas} p.` : null, s.grootte ? mb(s.grootte) : null, punten ? `${punten} ${punten === 1 ? 'punt' : 'punten'}` : 'voldoet'].filter(Boolean).join(' · ')}</p>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="klein">De Rol leest of een bestand zich als pdf/a aanmeldt; een volledige pdf/a-validatie doet hij niet. Alle controles gebeuren op deze computer.</p>
        </section>
      )}
    </div>
  )
}

function Groep({ id, titel, sub, leeg, punten }: { id: string; titel: string; sub?: string; leeg: string; punten: Punt[] }) {
  // De teller telt wat niet voldoet; punten om te controleren staan wel in de lijst.
  const fout = punten.filter((p) => p.status === 'fout').length
  return (
    <div className="groep" aria-labelledby={`groep-${id}`}>
      <h3 id={`groep-${id}`} className="groep-kop">{titel} {(fout || punten.length) > 0 && <span className="aantal">{fout || punten.length}</span>}</h3>
      {sub && <p className="groep-sub">{sub}</p>}
      {punten.length === 0 ? (
        <p className="groep-leeg">{leeg}</p>
      ) : (
        <ul className="groep-lijst">
          {perBestand(punten).map(([bestand, lijst]) => (
            <li key={bestand ?? 'dossier'}>
              <p className="groep-bestand">{bestand ?? 'Alle stukken samen'}</p>
              <ul className="bevindingen">
                {lijst.map((p, i) => (
                  <li key={i} className={`bevinding ${p.status}`}>
                    <span className="stip" aria-hidden="true" />
                    <div>
                      <p className="b-titel"><span className="sr">{p.status === 'fout' ? 'Voldoet niet' : 'Controleren'}: </span>{p.titel}</p>
                      {p.bron && <p className="b-bron">{p.bron}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
