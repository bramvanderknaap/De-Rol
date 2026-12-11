import { useCallback, useMemo, useRef, useState } from 'react'
import { genoemdeProducties } from '../lib/verwijzingen'
import { controleerBestandsnaam, controleerNummering, leesProductienaam, lijktProductie } from '../lib/bestandsnaam'
import type { Bevinding, Soort, Status, Stuk } from '../lib/types'
import type { Onderdeel } from '../lib/word'
import Herstel from './Herstel'
import Inkorten from './Inkorten'

const VOLGORDE: Record<Status, number> = { fout: 0, 'let-op': 1, info: 2, ok: 3 }
const LABEL: Record<Status, string> = { fout: 'Voldoet niet', 'let-op': 'Controleren', info: 'Ter info', ok: 'Voldoet' }

function ergste(b: Bevinding[]): Status {
  return b.reduce<Status>((s, x) => (VOLGORDE[x.status] < VOLGORDE[s] ? x.status : s), 'ok')
}

function mb(bytes: number) {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} kB`
  return `${(bytes / 1000 / 1000).toFixed(1).replace('.', ',')} MB`
}

let teller = 0

export default function Stukken() {
  const [stukken, setStukken] = useState<Stuk[]>([])
  const [partij, setPartij] = useState<'EIS' | 'GED'>('EIS')
  const [slepen, setSlepen] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [gekopieerd, setGekopieerd] = useState(false)
  const invoer = useRef<HTMLInputElement>(null)
  const [woord, setWoord] = useState<WoordBestand[]>([])
  const [inkort, setInkort] = useState<string | null>(null)
  const [overgeslagen, setOvergeslagen] = useState<string[]>([])

  const verwerk = useCallback(async (stuk: Stuk) => {
    const naamBevindingen = controleerBestandsnaam(stuk.naam)
    try {
      const { analyseer } = await import('../lib/analyse')
      const a = await analyseer(stuk.bestand, stuk.soort)
      setStukken((lijst) =>
        lijst.map((s) => (s.id === stuk.id ? { ...s, bezig: false, paginas: a.paginas, tekstPerPagina: a.tekstPerPagina, bevindingen: [...naamBevindingen, ...a.bevindingen] } : s)),
      )
    } catch {
      setStukken((lijst) =>
        lijst.map((s) => (s.id === stuk.id ? { ...s, bezig: false, bevindingen: [...naamBevindingen, { status: 'fout', titel: 'Controle mislukt', uitleg: 'Het bestand kon niet worden gelezen.' }] } : s)),
      )
    }
  }, [])

  // Word-bestanden: eerst alleen controleren. Aanpassen gebeurt pas als de indiener een voorstel accepteert.
  async function woordToe(bestanden: File[]) {
    const { controleerWord } = await import('../lib/word')
    for (const f of bestanden) {
      const id = `w${++teller}`
      setWoord((w) => [...w, { id, naam: f.name, bezig: true, aangepast: [] }])
      try {
        const bytes = new Uint8Array(await f.arrayBuffer())
        const open = await controleerWord(bytes)
        // Ook de naam: de pdf die je uit Word opslaat, krijgt meestal dezelfde naam.
        const { schoneBasis } = await import('../lib/herstel')
        const schoon = `${schoneBasis(f.name.replace(/\.docx$/i, '')) || 'stuk'}.docx`
        setWoord((w) => w.map((x) => (x.id === id ? { ...x, bezig: false, bytes, open, nieuweNaam: schoon !== f.name ? schoon : undefined } : x)))
      } catch {
        setWoord((w) => w.map((x) => (x.id === id ? { ...x, bezig: false, fout: 'Dit Word-bestand kon niet worden gelezen.' } : x)))
      }
    }
  }

  async function accepteerWoord(id: string, keuze: (Onderdeel | 'naam')[]) {
    const { pasWordAan, controleerWord } = await import('../lib/word')
    const w = woord.find((x) => x.id === id)
    if (!w?.bytes) return
    const onderdelen = keuze.filter((k): k is Onderdeel => k !== 'naam')
    const r = onderdelen.length ? await pasWordAan(w.bytes, onderdelen) : { bytes: w.bytes, wijzigingen: [] as string[] }
    const open = onderdelen.length ? await controleerWord(r.bytes) : w.open
    const hernoem = keuze.includes('naam') && w.nieuweNaam
    setWoord((l) => l.map((x) => (x.id === id ? {
      ...x,
      bytes: r.bytes,
      open,
      naam: hernoem ? x.nieuweNaam! : x.naam,
      nieuweNaam: hernoem ? undefined : x.nieuweNaam,
      aangepast: [...x.aangepast, ...(hernoem ? [`hernoemd (was "${x.naam}")`] : []), ...r.wijzigingen],
    } : x)))
  }

  async function voegToe(lijst: FileList | null) {
    if (!lijst?.length) return
    const { alle, overgeslagen } = await pakUit([...lijst])
    setOvergeslagen(overgeslagen)
    const isWoord = (f: File) => /\.docx$/i.test(f.name)
    if (alle.some(isWoord)) woordToe(alle.filter(isWoord))
    const pdfs = alle.filter((f) => !isWoord(f))
    if (!pdfs.length) return
    const nieuw: Stuk[] = pdfs.map((f) => ({
      id: `s${++teller}`,
      bestand: f,
      naam: f.name,
      grootte: f.size,
      soort: lijktProductie(f.name) ? 'productie' : 'processtuk',
      bezig: true,
      bevindingen: [],
    }))
    setStukken((oud) => [...oud, ...nieuw])
    nieuw.forEach(verwerk)
  }

  function wijzigSoort(stuk: Stuk, soort: Soort) {
    const bijgewerkt = { ...stuk, soort, bezig: true, bevindingen: [] }
    setStukken((lijst) => lijst.map((s) => (s.id === stuk.id ? bijgewerkt : s)))
    verwerk(bijgewerkt)
  }

  // Vervang een stuk door de herstelde versie(s) op dezelfde plek en controleer opnieuw.
  function vervang(oud: Stuk, nieuw: { bestand: File; hersteld: string[] }[]) {
    const stukjes: Stuk[] = nieuw.map(({ bestand, hersteld }) => ({
      id: `s${++teller}`, bestand, naam: bestand.name, grootte: bestand.size, soort: oud.soort, bezig: true, bevindingen: [], hersteld,
    }))
    setStukken((lijst) => lijst.flatMap((s) => (s.id === oud.id ? stukjes : [s])))
    stukjes.forEach(verwerk)
  }

  function verwijder(id: string) {
    setStukken((lijst) => lijst.filter((s) => s.id !== id))
    if (inkort === id) setInkort(null)
  }

  const processtukken = stukken.filter((s) => s.soort === 'processtuk')
  const producties = useMemo(
    () =>
      stukken
        .filter((s) => s.soort === 'productie')
        .map((s) => ({ stuk: s, naam: leesProductienaam(s.naam) }))
        .sort((a, b) => (a.naam?.partij ?? 'ZZZ').localeCompare(b.naam?.partij ?? 'ZZZ') || (a.naam?.nummer ?? 1e9) - (b.naam?.nummer ?? 1e9) || (a.naam?.deel ?? 0) - (b.naam?.deel ?? 0)),
    [stukken],
  )

  // Dossiercontroles: nummering (art. 2.14) en verwijzingen in de processtukken.
  const dossier = useMemo(() => {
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
  }, [producties, processtukken, partij])

  // Eén regel per productie: delen ("deel 1", "deel 2") samen, met opgetelde pagina's.
  const overzicht = useMemo(() => {
    const rijen: { id: string; nummer: number; omschrijving: string; paginas?: number }[] = []
    for (const { stuk, naam } of producties) {
      if (!naam || !naam.partij.startsWith(partij)) continue
      const rij = rijen.find((r) => r.nummer === naam.nummer)
      if (rij) { rij.paginas = rij.paginas !== undefined && stuk.paginas !== undefined ? rij.paginas + stuk.paginas : undefined; continue }
      rijen.push({ id: stuk.id, nummer: naam.nummer, omschrijving: naam.omschrijving.replace(/\s*\bdeel\s+\d+\b/i, ''), paginas: stuk.paginas })
    }
    return rijen
  }, [producties, partij])
  const bezig = stukken.some((s) => s.bezig)

  async function kopieer() {
    const regels = overzicht.map((r) => `Productie ${r.nummer}\t${r.omschrijving}${r.paginas ? `\t${r.paginas} p.` : ''}`)
    await navigator.clipboard.writeText(`Productieoverzicht ${partij === 'EIS' ? 'eiser' : 'gedaagde'}\n\n${regels.join('\n')}`)
    setGekopieerd(true)
    setTimeout(() => setGekopieerd(false), 2000)
  }

  // Zolang producties nog geen herkenbaar nummer hebben, zegt de nummercontrole weinig: Herstel lost dat eerst op.
  const nogTeDoen = producties.some((p) => !p.naam) ? [] : dossier.filter((d) => d.status === 'fout' || d.status === 'let-op')
  const gesorteerd = [...processtukken, ...producties.map((p) => p.stuk)]

  return (
    <div className="stukken">
      <section className="intro">
        <h1>Stukken controleren</h1>
        <p className="lead">Sleep je processtuk en producties hierheen. De Rol controleert ze op de eisen van het procesreglement en stelt aanpassingen voor waar iets niet voldoet.</p>
      </section>

      <div
        className={`neerzet${slepen ? ' actief' : ''}${stukken.length || woord.length ? ' compact' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSlepen(true) }}
        onDragLeave={() => setSlepen(false)}
        onDrop={(e) => { e.preventDefault(); setSlepen(false); voegToe(e.dataTransfer.files) }}
      >
        <input ref={invoer} type="file" accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.zip,application/zip" multiple hidden onChange={(e) => { voegToe(e.target.files); e.target.value = '' }} />
        <svg className="neerzet-icoon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" /><path d="M4.5 14.5v3A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5v-3" /></svg>
        <div className="neerzet-tekst">
          <p className="neerzet-titel">{stukken.length || woord.length ? 'Meer bestanden toevoegen' : 'Sleep je bestanden hierheen'}</p>
          <p className="neerzet-sub">Pdf, Word of een zip. Alles blijft op je eigen computer.</p>
        </div>
        <button className="knop" onClick={() => invoer.current?.click()}>Kies bestanden</button>
      </div>
      {overgeslagen.length > 0 && (
        <p className="melding let-op" role="status">Niet meegenomen, want geen pdf of Word-bestand: {overgeslagen.join(', ')}.</p>
      )}

      {stukken.length === 0 && woord.length === 0 && (
        <ol className="stappen">
          <li><span className="stap-nr">1</span><div><p className="stap-titel">Controleren</p><p>PDF/A, 25 MB, beveiliging, tekstlaag, bestandsnaam, opmaak en de nummering van producties.</p></div></li>
          <li><span className="stap-nr">2</span><div><p className="stap-titel">Aanpassingen accepteren</p><p>Wat niet voldoet, staat direct onder je bestanden met een voorstel. Accepteer een voor een, of alles tegelijk met Pls fix!</p></div></li>
          <li><span className="stap-nr">3</span><div><p className="stap-titel">Downloaden</p><p>Alles in één zip, met het productieoverzicht erbij. Je originelen blijven ongewijzigd.</p></div></li>
        </ol>
      )}

      {(stukken.length > 0 || woord.length > 0) && (
        <Herstel stukken={stukken} woord={woord} partij={partij} onPartij={setPartij} onVervang={vervang} onWoord={accepteerWoord} onWis={() => { setStukken([]); setWoord([]); setOpen(null); setInkort(null) }} />
      )}

      {woord.length > 0 && (
        <section className="blok" aria-labelledby="woord-kop">
          <div className="blok-kop">
            <h2 id="woord-kop">Word-bestanden</h2>
            <button className="tekstknop" onClick={() => setWoord([])}>Wissen</button>
          </div>
          <ul className="lijst">
            {woord.map((w) => <WoordRegel key={w.id} w={w} />)}
          </ul>
          {woord.some((w) => w.aangepast.length) && <p className="klein">Sla het aangepaste bestand in Word op als pdf met de optie PDF/A om het in te dienen.</p>}
        </section>
      )}

      {stukken.length > 0 && (
        <section className="blok" aria-labelledby="bestanden-kop">
          <div className="blok-kop">
            <h2 id="bestanden-kop">Bestanden</h2>
            <span className="klein" aria-live="polite">{bezig ? 'Bezig met controleren…' : `${gesorteerd.filter((s) => { const e = ergste(s.bevindingen); return e === 'ok' || e === 'info' }).length} van ${gesorteerd.length} in orde`}</span>
          </div>
          {nogTeDoen.length > 0 && (
            <ul className="dossier">{nogTeDoen.map((b, i) => <BevindingRegel key={i} b={b} />)}</ul>
          )}
          <ul className="lijst">
            {gesorteerd.map((s) => (
              <StukRegel key={s.id} stuk={s} open={open === s.id} onOpen={() => setOpen(open === s.id ? null : s.id)} onSoort={(x) => wijzigSoort(s, x)} onWeg={() => verwijder(s.id)} onInkort={s.soort === 'processtuk' ? () => setInkort(s.id) : undefined} />
            ))}
          </ul>
        </section>
      )}

      {(() => {
        const stuk = processtukken.find((s) => s.id === inkort && s.tekstPerPagina)
        return stuk ? <Inkorten key={stuk.id} stuk={stuk} onSluit={() => setInkort(null)} /> : null
      })()}

      {overzicht.length > 0 && (
        <details className="blok overzicht">
          <summary>Productieoverzicht ({overzicht.length})</summary>
          <p className="klein">Bij elk processtuk hoort een overzicht van de producties met een korte aanduiding van de inhoud (art. 2.14). Het zit ook in de zip.</p>
          <table>
            <thead><tr><th scope="col">Nr.</th><th scope="col">Omschrijving</th><th scope="col" className="getal">Pagina's</th></tr></thead>
            <tbody>
              {overzicht.map((r) => (
                <tr key={r.id}><td className="getal">{r.nummer}</td><td>{r.omschrijving}</td><td className="getal">{r.paginas ?? '–'}</td></tr>
              ))}
            </tbody>
          </table>
          <button className="knop stil" onClick={kopieer}>{gekopieerd ? 'Gekopieerd' : 'Kopieer overzicht'}</button>
        </details>
      )}
    </div>
  )
}

export type WoordBestand = { id: string; naam: string; bezig: boolean; aangepast: string[]; open?: Onderdeel[]; nieuweNaam?: string; bytes?: Uint8Array; fout?: string }

// Naam van het aangepaste Word-bestand, zonder haakjes (die mogen niet in een bestandsnaam voor Mijn Rechtspraak).
export function aangepasteNaam(naam: string): string {
  return /\baangepast\.docx$/i.test(naam) ? naam : naam.replace(/\.docx$/i, ' aangepast.docx')
}

function WoordRegel({ w }: { w: WoordBestand }) {
  async function haal() {
    const { download } = await import('../lib/herstel')
    download(new Blob([w.bytes! as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), aangepasteNaam(w.naam))
  }
  const open = (w.open?.length ?? 0) + (w.nieuweNaam ? 1 : 0)
  const status = w.bezig ? 'bezig' : w.fout || open ? 'fout' : 'ok'
  const sub = w.bezig
    ? 'Bezig met controleren…'
    : w.fout ?? [open ? `${open} ${open === 1 ? 'voorstel' : 'voorstellen'} staan hierboven` : 'De opmaak voldoet', w.aangepast.length ? `aangepast: ${w.aangepast.join(', ')}` : ''].filter(Boolean).join('; ') + '.'
  return (
    <li className="regel">
      <span className={`stip ${status}`} aria-hidden="true" />
      <div className="regel-tekst">
        <p className="regel-naam">{w.naam}</p>
        <p className="regel-sub">{sub}</p>
      </div>
      {w.aangepast.length > 0 && <button className="knop klein" onClick={haal}>Download</button>}
    </li>
  )
}

function BevindingRegel({ b }: { b: Bevinding }) {
  return (
    <li className={`bevinding ${b.status}`}>
      <span className="stip" aria-hidden="true" />
      <div>
        <p className="b-titel"><span className="sr">{LABEL[b.status]}: </span>{b.titel}</p>
        {b.uitleg && <p className="b-uitleg">{b.uitleg}</p>}
        {b.bron && <p className="b-bron">{b.bron}</p>}
      </div>
    </li>
  )
}

// Inkorten alleen aanbieden als het stuk echt te lang is (meer dan 25 pagina's, art. 2.13)
// of als het bestand boven de grens van 25 MB uitkomt.
const MAX_PAGINAS = 25
const MAX_BYTES = 25 * 1000 * 1000
function teLang(stuk: Pick<Stuk, 'paginas' | 'grootte'>): boolean {
  return (stuk.paginas ?? 0) > MAX_PAGINAS || stuk.grootte > MAX_BYTES
}

async function haalStuk(stuk: Stuk) {
  const { download } = await import('../lib/herstel')
  download(stuk.bestand, stuk.naam)
}

function StukRegel({ stuk, open, onOpen, onSoort, onWeg, onInkort }: { stuk: Stuk; open: boolean; onOpen: () => void; onSoort: (s: Soort) => void; onWeg: () => void; onInkort?: () => void }) {
  const status = stuk.bezig ? 'bezig' : ergste(stuk.bevindingen)
  const punten = stuk.bevindingen.filter((b) => b.status === 'fout' || b.status === 'let-op').sort((a, b) => VOLGORDE[a.status] - VOLGORDE[b.status])
  const goed = stuk.bevindingen.filter((b) => b.status === 'ok' || b.status === 'info')
  const samenvatting = stuk.bezig ? 'Bezig…' : punten.length === 0 ? (stuk.hersteld?.length ? 'Aangepast, voldoet' : 'Voldoet') : `${punten.length} ${punten.length === 1 ? 'punt' : 'punten'}`
  return (
    <li className={`regel stuk${open ? ' open' : ''}`}>
      <div className="stuk-rij">
      <button className="stuk-kop" aria-expanded={open} onClick={onOpen}>
        <span className={`stip ${status}`} aria-hidden="true" />
        <span className="regel-tekst">
          <span className="regel-naam">{stuk.naam}</span>
          <span className="regel-sub">{[stuk.soort === 'processtuk' ? 'Processtuk' : 'Productie', stuk.paginas ? `${stuk.paginas} p.` : null, mb(stuk.grootte)].filter(Boolean).join(' · ')}</span>
        </span>
        <span className={`label ${status}`}>{samenvatting}</span>
        <svg className="pijltje" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
      </button>
        {!stuk.bezig && (
          <button className="rondknop download" onClick={() => haalStuk(stuk)} aria-label={`Download ${stuk.naam}`} title="Download dit bestand">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5" /><path d="M4.5 16.5v1A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5v-1" /></svg>
          </button>
        )}
      </div>
      {open && (
        <div className="stuk-detail">
          {stuk.hersteld?.length ? <p className="hersteld-door">Aangepast door De Rol: {stuk.hersteld.join(', ')}.</p> : null}
          {stuk.bezig ? <p className="klein">Bezig met controleren…</p> : punten.length > 0 && <ul className="bevindingen">{punten.map((b, i) => <BevindingRegel key={i} b={b} />)}</ul>}
          {!stuk.bezig && goed.length > 0 && (
            <details className="goed">
              <summary>In orde ({goed.length})</summary>
              <ul>{goed.map((b, i) => <li key={i}>{b.titel}</li>)}</ul>
            </details>
          )}
          <div className="stuk-acties">
            <label className="veld-inline">
              Soort
              <select value={stuk.soort} onChange={(e) => onSoort(e.target.value as Soort)}>
                <option value="processtuk">processtuk</option>
                <option value="productie">productie</option>
              </select>
            </label>
            <span className="acties-rechts">
              {onInkort && !stuk.bezig && teLang(stuk) && stuk.tekstPerPagina?.some((t) => t.trim()) && (
                <button className="knop stil klein" onClick={onInkort}>Inkorten</button>
              )}
              <button className="tekstknop" onClick={onWeg}>Verwijderen</button>
            </span>
          </div>
        </div>
      )}
    </li>
  )
}

// Een zip wordt in de browser uitgepakt; alleen pdf- en Word-bestanden gaan door. De rest wordt gemeld.
async function pakUit(lijst: File[]): Promise<{ alle: File[]; overgeslagen: string[] }> {
  const alle: File[] = []
  const overgeslagen: string[] = []
  const bruikbaar = (naam: string) => /\.(pdf|docx)$/i.test(naam)
  for (const f of lijst) {
    if (/\.zip$/i.test(f.name)) {
      try {
        const { unzipSync } = await import('fflate')
        const inhoud = unzipSync(new Uint8Array(await f.arrayBuffer()))
        for (const [pad, bytes] of Object.entries(inhoud)) {
          const naam = utf8Naam(pad.split('/').pop() ?? '')
          // Mappen, Mac-resten en leesmij-bestanden stilletjes overslaan.
          if (!naam || pad.endsWith('/') || pad.startsWith('__MACOSX/') || naam.startsWith('.') || /\.(txt|md|ini|db)$/i.test(naam)) continue
          if (bruikbaar(naam)) alle.push(new File([bytes as BlobPart], naam, { type: /\.pdf$/i.test(naam) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
          else overgeslagen.push(naam)
        }
      } catch {
        overgeslagen.push(`${f.name} (zip kon niet worden uitgepakt)`)
      }
    } else if (bruikbaar(f.name)) alle.push(f)
    else overgeslagen.push(f.name)
  }
  return { alle, overgeslagen }
}

// Zips zonder UTF-8-vlag (o.a. Linux, oudere Mac) geven namen als latin1; probeer ze als UTF-8 te lezen.
function utf8Naam(naam: string): string {
  if (![...naam].every((c) => c.charCodeAt(0) < 256) || !/[\u0080-\u00ff]/.test(naam)) return naam
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(naam, (c) => c.charCodeAt(0)))
  } catch {
    return naam
  }
}
