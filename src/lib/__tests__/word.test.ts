import { describe, expect, test } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { controleerWord, pasWordAan } from '../word'

function docx(document: string, styles: string) {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(styles),
  })
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

describe('Word-opmaak volgens art. 2.13', () => {
  test('te kleine marges, letters en regelafstand worden opgehoogd; voetnoten en superscript niet', async () => {
    const doc = `<w:document ${W}><w:body>
      <w:p><w:pPr><w:spacing w:line="216" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t>tekst</w:t></w:r></w:p>
      <w:p><w:pPr><w:spacing w:line="200" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:vertAlign w:val="superscript"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:p>
      <w:p><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>groot</w:t></w:r></w:p>
      <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1701" w:right="850" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
    </w:body></w:document>`
    const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:rPr><w:sz w:val="18"/></w:rPr></w:style></w:styles>`
    const r = await pasWordAan(docx(doc, styles))
    expect(r.wijzigingen).toEqual(['paginaformaat naar A4', 'marges naar 2,5 cm', 'lettergrootte naar 11 punt', 'regelafstand naar minimaal 1'])
    const uit = unzipSync(r.bytes)
    const d = strFromU8(uit['word/document.xml'])
    const s = strFromU8(uit['word/styles.xml'])
    expect(d).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
    expect(d).toContain('w:top="1701" w:right="1418" w:bottom="1418" w:left="1418" w:header="720"')
    expect(d).toContain('<w:sz w:val="22"/><w:szCs w:val="22"/><w:t>'.replace('<w:t>', '</w:rPr><w:t>'))
    expect(d).toContain('<w:vertAlign w:val="superscript"/><w:sz w:val="16"/>') // voetnootverwijzing blijft
    expect(d).toContain('<w:sz w:val="24"/>') // groter blijft groter
    expect(d).toContain('<w:spacing w:line="360" w:lineRule="auto"/>')
    expect(d).not.toMatch(/w:line="(216|200)"/)
    expect(s).toContain('<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/>')
    expect(s).toContain('<w:name w:val="footnote text"/><w:rPr><w:sz w:val="18"/>') // voetnoottekst blijft
  })

  test('een bestand dat al voldoet, blijft byte voor byte gelijk', async () => {
    const doc = `<w:document ${W}><w:body><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr></w:body></w:document>`
    const bytes = docx(doc, `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`)
    const r = await pasWordAan(bytes)
    expect(r.wijzigingen).toEqual([])
    expect(r.bytes).toBe(bytes)
  })

  test('alleen het geaccepteerde onderdeel wordt aangepast', async () => {
    const doc = `<w:document ${W}><w:body><w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>x</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="1418" w:bottom="1418" w:left="1418"/></w:sectPr></w:body></w:document>`
    const bytes = docx(doc, `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`)
    expect(await controleerWord(bytes)).toEqual(['marge', 'letter'])
    const r = await pasWordAan(bytes, ['marge'])
    expect(r.wijzigingen).toEqual(['marges naar 2,5 cm'])
    const d = strFromU8(unzipSync(r.bytes)['word/document.xml'])
    expect(d).toContain('w:top="1418"')
    expect(d).toContain('<w:sz w:val="18"/>') // letter nog niet geaccepteerd
    expect(await controleerWord(r.bytes)).toEqual(['letter'])
  })
})
