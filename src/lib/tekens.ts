// Namen met verminkte tekens herstellen. Dat gebeurt als een zip met UTF-8-namen wordt uitgepakt
// alsof de namen in een oude Windows-codetabel staan: "définitief" wordt dan "d├®finitief" (codetabel 850,
// Nederlandse Windows) of "dÃ©finitief" (Latin-1).

// Bovenste helft (0x80–0xFF) van codetabel 850 en 437.
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ '
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '

function terugNaarBytes(s: string, tabel: string | null): Uint8Array | null {
  const uit: number[] = []
  for (const t of s) {
    const c = t.charCodeAt(0)
    if (c < 0x80) { uit.push(c); continue }
    const i = tabel ? tabel.indexOf(t) : c < 0x100 ? c - 0x80 : -1
    if (i < 0) return null
    uit.push(0x80 + i)
  }
  return Uint8Array.from(uit)
}

// Geeft de herstelde naam, of de naam zelf als er niets verminkt lijkt.
export function herstelTekens(s: string): string {
  if (!/[^\x00-\x7f]/.test(s)) return s
  for (const tabel of [CP850, CP437, null]) {
    const bytes = terugNaarBytes(s, tabel)
    if (!bytes) continue
    try {
      const tekst = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      // Alleen accepteren als er gewone letters met accent uit komen (À tot ſ); anders was het al goed
      // of past deze tabel niet ("dÃ©" geeft in tabel 850 "dǸ", in Latin-1 "dé").
      if (tekst !== s && /[^\x00-\x7f]/.test(tekst) && [...tekst].every((t) => t.charCodeAt(0) < 0x80 || /[\u00c0-\u017f]/.test(t))) return tekst
    } catch {
      // geen geldige UTF-8 in deze tabel: volgende proberen
    }
  }
  return s
}
