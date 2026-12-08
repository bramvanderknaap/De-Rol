// Inkorten (proefversie met Claude): hulpfuncties in de browser.
// De serverfunctie (api/inkorten.js) geeft voorstellen; hier zoeken we ze terug in de tekst
// en passen we alleen toe wat de advocaat overneemt.

export type Wijziging = { origineel: string; voorstel: string; reden: string }
export type Gevonden = Wijziging & { index: number; begin: number; eind: number }
export type Uitkomst = { wijzigingen: Wijziging[]; toelichting: string; model?: string; usage?: { input_tokens: number; output_tokens: number } }

// Eén doorlopende tekst met enkele spaties: zo ziet Claude hem en zo zoeken we terug.
export function maakTekst(paginas: string[]): string {
  return paginas
    .join('\n')
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

export function woorden(tekst: string): number {
  return tekst.split(/\s+/).filter(Boolean).length
}

// Zoekt elke wijziging in de tekst, in volgorde, zonder overlap. Wat niet letterlijk terug te vinden is, valt af.
export function zoek(tekst: string, wijzigingen: Wijziging[]): { gevonden: Gevonden[]; nietGevonden: Wijziging[] } {
  const gevonden: Gevonden[] = []
  const nietGevonden: Wijziging[] = []
  let vanaf = 0
  wijzigingen.forEach((w, index) => {
    const origineel = w.origineel.replace(/\s+/g, ' ').trim()
    if (!origineel || origineel === w.voorstel.replace(/\s+/g, ' ').trim()) return
    let begin = tekst.indexOf(origineel, vanaf)
    if (begin < 0) begin = tekst.indexOf(origineel) // niet in volgorde: dan overal zoeken
    const overlapt = begin >= 0 && gevonden.some((g) => begin < g.eind && begin + origineel.length > g.begin)
    if (begin < 0 || overlapt) { nietGevonden.push(w); return }
    gevonden.push({ ...w, origineel, voorstel: w.voorstel.replace(/\s+/g, ' ').trim(), index, begin, eind: begin + origineel.length })
    vanaf = begin + origineel.length
  })
  return { gevonden: gevonden.sort((a, b) => a.begin - b.begin), nietGevonden }
}

// Past alleen de gekozen wijzigingen toe.
export function pasToe(tekst: string, gevonden: Gevonden[], gekozen: Set<number>): string {
  let uit = ''
  let positie = 0
  for (const g of gevonden) {
    if (!gekozen.has(g.index)) continue
    uit += tekst.slice(positie, g.begin) + g.voorstel
    positie = g.eind
  }
  uit += tekst.slice(positie)
  return uit.replace(/ {2,}/g, ' ').replace(/ ([.,;:])/g, '$1').trim()
}

// Verschil per woord, voor de weergave met doorhalen en onderstrepen.
export type Stukje = { soort: 'gelijk' | 'weg' | 'erbij'; tekst: string }
export function verschil(oud: string, nieuw: string): Stukje[] {
  const a = oud.split(/(\s+)/).filter(Boolean)
  const b = nieuw.split(/(\s+)/).filter(Boolean)
  // Langste gemeenschappelijke deelreeks; teksten zijn kort (een passage), dus kwadratisch is prima.
  const n = a.length, m = b.length
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const uit: Stukje[] = []
  const voeg = (soort: Stukje['soort'], s: string) => {
    const laatste = uit[uit.length - 1]
    if (laatste && laatste.soort === soort) laatste.tekst += s
    else uit.push({ soort, tekst: s })
  }
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { voeg('gelijk', a[i]); i++; j++ }
    else if (t[i + 1][j] >= t[i][j + 1]) voeg('weg', a[i++])
    else voeg('erbij', b[j++])
  }
  while (i < n) voeg('weg', a[i++])
  while (j < m) voeg('erbij', b[j++])
  return uit
}
