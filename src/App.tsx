import { useEffect, useState } from 'react'
import Stukken from './components/Stukken'
import Griffie from './components/Griffie'
import Termijnen from './components/Termijnen'
import Dagvaarding from './components/Dagvaarding'
import LegalPaceLogo from './components/LegalPaceLogo'

type Tab = 'griffie' | 'stukken' | 'dagvaarding' | 'termijnen'
type Thema = 'licht' | 'donker'

function huidigThema(): Thema {
  const gekozen = document.documentElement.dataset.thema
  if (gekozen === 'licht' || gekozen === 'donker') return gekozen
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'donker' : 'licht'
}

function ThemaKnop() {
  const [thema, setThema] = useState<Thema>(huidigThema)
  function wissel() {
    const nieuw: Thema = thema === 'licht' ? 'donker' : 'licht'
    document.documentElement.dataset.thema = nieuw
    try { localStorage.setItem('thema', nieuw) } catch { /* privévenster: alleen voor deze sessie */ }
    setThema(nieuw)
  }
  const label = thema === 'licht' ? 'Donker thema' : 'Licht thema'
  return (
    <button className="thema-knop" onClick={wissel} aria-label={label} title={label}>
      {thema === 'licht' ? (
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" />{Array.from({ length: 8 }, (_, i) => <line key={i} x1="12" y1="2.5" x2="12" y2="5" transform={`rotate(${i * 45} 12 12)`} />)}</svg>
      )}
    </button>
  )
}

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

// Knop om De Rol als app te installeren. Alleen zichtbaar als de browser dat aanbiedt (Chrome, Edge).
function Installeer() {
  const [aanbod, setAanbod] = useState<InstallEvent | null>(null)
  useEffect(() => {
    const opAanbod = (e: Event) => { e.preventDefault(); setAanbod(e as InstallEvent) }
    const opGeinstalleerd = () => setAanbod(null)
    window.addEventListener('beforeinstallprompt', opAanbod)
    window.addEventListener('appinstalled', opGeinstalleerd)
    return () => { window.removeEventListener('beforeinstallprompt', opAanbod); window.removeEventListener('appinstalled', opGeinstalleerd) }
  }, [])
  if (!aanbod) return null
  async function installeer() {
    await aanbod!.prompt()
    await aanbod!.userChoice
    setAanbod(null)
  }
  return (
    <div className="installeer">
      <p>Installeer De Rol als app. Na één keer openen werkt hij ook zonder internet.</p>
      <button className="knop stil" onClick={installeer}>Installeer als app</button>
    </div>
  )
}

function leesTab(): Tab {
  if (location.hash === '#termijnen') return 'termijnen'
  if (location.hash === '#dagvaarding') return 'dagvaarding'
  if (location.hash === '#stukken' || location.hash === '#advocaat') return 'stukken'
  return 'griffie'
}

export default function App() {
  const [tab, setTab] = useState<Tab>(leesTab)

  useEffect(() => {
    const opHash = () => setTab(leesTab())
    window.addEventListener('hashchange', opHash)
    return () => window.removeEventListener('hashchange', opHash)
  }, [])

  function kies(t: Tab) {
    history.replaceState(null, '', t === 'griffie' ? location.pathname : `#${t}`)
    setTab(t)
  }

  return (
    <div className="pagina">
      <header className="kop">
        <div className="kop-binnen">
          <a className="merk" href="#" onClick={(e) => { e.preventDefault(); kies('griffie') }}>
            {/* Beeldmerk: een procesdossier (map met tabblad en stukken). */}
            <svg viewBox="0 0 32 32" aria-hidden="true" className="merk-teken">
              <path d="M4.5 9V7a1.5 1.5 0 0 1 1.5-1.5h6l2 2.5h12a1.5 1.5 0 0 1 1.5 1.5V11" />
              <path d="M8 11V9.5h17V11" />
              <path d="M3.5 11h25l-1.6 14.2a1.5 1.5 0 0 1-1.5 1.3H6.6a1.5 1.5 0 0 1-1.5-1.3Z" />
              <path d="M11 18h10" />
            </svg>
            <span className="merk-naam">De Rol</span>
          </a>
          <nav className="schakelaar" aria-label="Onderdelen">
            <button aria-current={tab === 'griffie' ? 'page' : undefined} onClick={() => kies('griffie')}>Griffie</button>
            <button aria-current={tab === 'stukken' ? 'page' : undefined} onClick={() => kies('stukken')}>Advocaat</button>
            <button aria-current={tab === 'dagvaarding' ? 'page' : undefined} onClick={() => kies('dagvaarding')}>Dagvaarding</button>
            <button aria-current={tab === 'termijnen' ? 'page' : undefined} onClick={() => kies('termijnen')}>Termijnen</button>
          </nav>
          <ThemaKnop />
        </div>
      </header>

      <main className="inhoud">{tab === 'griffie' ? <Griffie /> : tab === 'stukken' ? <Stukken /> : tab === 'dagvaarding' ? <Dagvaarding /> : <Termijnen />}</main>

      <footer className="voet">
        <Installeer />
        <div className="voet-binnen">
          <a href="https://legal-pace.com" className="legal-pace" aria-label="Een product van Legal Pace"><span>Een product van</span><LegalPaceLogo /></a>
          <p className="voet-tekst">
            Gebaseerd op het{' '}
            <a href="https://www.rechtspraak.nl/binaries/_rts_1790839394209/content/assets/uit/lov/pr/lov-pr-civiele-dagvaardingszaken-rechtbanken-kanton-en-handel-2e-versie-1-juli-2026.pdf" target="_blank" rel="noreferrer">Landelijk procesreglement civiele dagvaardingszaken</a>
            {' '}(1 juli 2026) en het Wetboek van Burgerlijke Rechtsvordering. De Rol is een hulpmiddel en vervangt geen eigen beoordeling. De Rol is geen dienst van de Rechtspraak.
          </p>
        </div>
      </footer>
    </div>
  )
}
