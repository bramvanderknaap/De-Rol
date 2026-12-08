import { useEffect, useMemo, useRef, useState } from 'react'
import { maakTekst, pasToe, verschil, woorden, zoek, type Uitkomst } from '../lib/inkorten'
import type { Stuk } from '../lib/types'

const CODE_SLEUTEL = 'de-rol-toegangscode'

function bewaardeCode() {
  try { return localStorage.getItem(CODE_SLEUTEL) ?? '' } catch { return '' }
}

export default function Inkorten({ stuk, onSluit }: { stuk: Stuk; onSluit: () => void }) {
  const tekst = useMemo(() => maakTekst(stuk.tekstPerPagina ?? []), [stuk])
  const [code, setCode] = useState(bewaardeCode)
  const [codeNodig, setCodeNodig] = useState(false)
  const [mate, setMate] = useState<'licht' | 'flink'>('licht')
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<string | null>(null)
  const [uitkomst, setUitkomst] = useState<Uitkomst | null>(null)
  const [gekozen, setGekozen] = useState<Set<number>>(new Set())
  const [gekopieerd, setGekopieerd] = useState(false)
  const vak = useRef<HTMLElement>(null)
  useEffect(() => { vak.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [])

  const { gevonden, nietGevonden } = useMemo(() => (uitkomst ? zoek(tekst, uitkomst.wijzigingen) : { gevonden: [], nietGevonden: [] }), [uitkomst, tekst])
  const nieuw = useMemo(() => pasToe(tekst, gevonden, gekozen), [tekst, gevonden, gekozen])
  const [voor, na] = [woorden(tekst), woorden(nieuw)]
  const paginas = stuk.paginas ?? 0

  async function vraag() {
    setBezig(true); setFout(null); setUitkomst(null)
    try { localStorage.setItem(CODE_SLEUTEL, code) } catch { /* privévenster */ }
    try {
      const r = await fetch('/api/inkorten', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, tekst, mate }) })
      const data = await r.json().catch(() => ({ uitleg: `De server gaf een onverwacht antwoord (${r.status}).` }))
      if (!r.ok) { if (data.fout === 'code') setCodeNodig(true); setFout(data.uitleg ?? data.fout ?? `Fout ${r.status}`); return }
      const u = data as Uitkomst
      setUitkomst(u)
      setGekozen(new Set(zoek(tekst, u.wijzigingen).gevonden.map((g) => g.index)))
    } catch {
      setFout('Geen verbinding met de server. Ben je online?')
    } finally {
      setBezig(false)
    }
  }

  function wissel(i: number) {
    setGekozen((g) => { const n = new Set(g); if (n.has(i)) n.delete(i); else n.add(i); return n })
  }

  async function kopieer() {
    await navigator.clipboard.writeText(nieuw)
    setGekopieerd(true)
    setTimeout(() => setGekopieerd(false), 2000)
  }

  async function bewaar() {
    const { download } = await import('../lib/herstel')
    download(new Blob([nieuw], { type: 'text/plain;charset=utf-8' }), stuk.naam.replace(/\.pdf$/i, ' (ingekort).txt'))
  }

  return (
    <section ref={vak} className="blok inkorten" aria-labelledby="inkorten-kop">
      <div className="blok-kop">
        <h2 id="inkorten-kop">Inkorten: {stuk.naam.replace(/\.pdf$/i, '')}</h2>
        <button className="knop stil" onClick={onSluit}>Sluiten</button>
      </div>

      <div className="inkorten-vak">
        <p className="inkorten-let-op"><strong>Proefversie.</strong> De tekst van dit stuk gaat naar Claude (Anthropic, Verenigde Staten). Gebruik dit alleen voor verzonnen of geanonimiseerde stukken. Claude past niets zelf aan: je krijgt voorstellen en kiest zelf wat je overneemt. De juridische inhoud (stellingen, bewijsaanbod, eis, verwijzingen) blijft staan.</p>

        {!uitkomst && (
          <div className="inkorten-vraag">
            <fieldset className="keuze">
              <legend>Hoeveel korter?</legend>
              <div className="segment">
                {(['licht', 'flink'] as const).map((m) => (
                  <label key={m} className={mate === m ? 'aan' : undefined}>
                    <input type="radio" name="mate" checked={mate === m} onChange={() => setMate(m)} />
                    {m === 'licht' ? 'Licht (± 10%)' : 'Flink (± 25%)'}
                  </label>
                ))}
              </div>
            </fieldset>
            {codeNodig && (
              <label className="veld">
                <span>Toegangscode</span>
                <input type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
              </label>
            )}
            <button className="knop" onClick={vraag} disabled={bezig || (codeNodig && !code) || tekst.length < 200}>{bezig ? 'Claude leest het stuk…' : 'Vraag een voorstel'}</button>
            <p className="klein">{bezig ? 'Dit duurt meestal een halve tot anderhalve minuut.' : `${voor.toLocaleString('nl-NL')} woorden, ${paginas} pagina${paginas === 1 ? '' : "'s"}.`}</p>
          </div>
        )}

        {fout && <p className="melding fout" role="alert">{fout}</p>}

        {uitkomst && (
          <>
            <div className="inkorten-stand" aria-live="polite">
              <p className="stand">{gekozen.size} van {gevonden.length} voorstellen overgenomen: {voor.toLocaleString('nl-NL')} → {na.toLocaleString('nl-NL')} woorden ({voor ? Math.round(((na - voor) / voor) * 100) : 0}%)</p>
              {paginas > 0 && <p className="klein">Ongeveer {Math.max(1, Math.round((paginas * na) / Math.max(voor, 1)))} in plaats van {paginas} pagina's. Het echte aantal hangt af van de opmaak in Word.</p>}
              {uitkomst.toelichting && <p className="b-uitleg">{uitkomst.toelichting}</p>}
            </div>
            <div className="inkorten-knoppen">
              <button className="knop stil" onClick={() => setGekozen(new Set(gevonden.map((g) => g.index)))}>Alles overnemen</button>
              <button className="knop stil" onClick={() => setGekozen(new Set())}>Niets overnemen</button>
              <button className="knop" onClick={kopieer}>{gekopieerd ? 'Gekopieerd' : 'Kopieer ingekorte tekst'}</button>
              <button className="knop stil" onClick={bewaar}>Download als tekst</button>
              <button className="knop stil" onClick={() => { setUitkomst(null); setFout(null) }}>Opnieuw</button>
            </div>
            <ol className="voorstellen">
              {gevonden.map((g) => {
                const voorContext = tekst.slice(Math.max(0, g.begin - 80), g.begin)
                const naContext = tekst.slice(g.eind, g.eind + 80)
                const aan = gekozen.has(g.index)
                return (
                  <li key={g.index} className={`voorstel-regel${aan ? ' aan' : ''}`}>
                    <label className="vink">
                      <input type="checkbox" checked={aan} onChange={() => wissel(g.index)} />
                      Overnemen
                    </label>
                    <p className="voorstel-tekst">
                      <span className="context">…{voorContext.replace(/^\S*\s/, '')}</span>
                      {verschil(g.origineel, g.voorstel).map((s, i) =>
                        s.soort === 'gelijk' ? <span key={i}>{s.tekst}</span> : s.soort === 'weg' ? <del key={i}>{s.tekst}</del> : <ins key={i}>{s.tekst}</ins>,
                      )}
                      <span className="context">{naContext.replace(/\s\S*$/, '')}…</span>
                    </p>
                    <p className="b-bron">{g.reden}</p>
                  </li>
                )
              })}
            </ol>
            {nietGevonden.length > 0 && <p className="klein">{nietGevonden.length} voorstel{nietGevonden.length > 1 ? 'len konden' : ' kon'} niet letterlijk in de tekst worden teruggevonden en {nietGevonden.length > 1 ? 'zijn' : 'is'} weggelaten.</p>}
            <p className="klein">Neem de wijzigingen over in je Word-bestand. Kopieer de ingekorte tekst als geheel, of gebruik de voorstellen hierboven als leidraad.</p>
          </>
        )}
      </div>
    </section>
  )
}
