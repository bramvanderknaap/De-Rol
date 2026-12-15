// Een zip wordt in de browser uitgepakt; alleen pdf- en Word-bestanden gaan door. De rest wordt gemeld.
export async function pakUit(lijst: File[]): Promise<{ alle: File[]; overgeslagen: string[] }> {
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
