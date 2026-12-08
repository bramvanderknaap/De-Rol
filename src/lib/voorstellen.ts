// Tekstvoorstellen voor onderdelen die in een dagvaarding ontbreken.
// Gebaseerd op de letterlijke tekst van art. 111 Rv en de artikelen waarnaar het verwijst
// (projectmap de-rol/bronnen/dagvaarding-bronnen.md). Tussen [haken] vult de advocaat zelf in.
// Inhoud (de eis, de gronden, de verweren) schrijft De Rol niet: alleen een kader.

import { isWerkdag, lang, plusDagen } from './datum'
import { vroegsteRoldatum, type Opties } from './dagvaarding'

export type Voorstel = { tekst: string; toelichting?: string }

// Eerste mogelijke roldag: in handelszaken de eerste woensdag (art. 1.5 procesreglement)
// op of na de vroegste roldatum. In kantonzaken verschillen de roldagen per rechtbank.
export function voorgesteldeRoldatum(betekening: Date, o: Opties): Date {
  let d = vroegsteRoldatum(betekening, o.woonplaats)
  if (o.zaak === 'handel') while (d.getDay() !== 3 || !isWerkdag(d)) d = plusDagen(d, 1)
  return d
}

export function voorstel(nr: string, o: Opties, betekening: Date, betekendBekend: boolean, rechtbank?: string): Voorstel | null {
  const handel = o.zaak === 'handel'
  const rb = rechtbank ?? '[naam]'
  switch (nr) {
    case '1': case '3': case '5': case '6':
      return { tekst: '', toelichting: 'Dit vult de deurwaarder in bij het uitbrengen van het exploot.' }
    case '2':
      return { tekst: 'Heden, [datum], op verzoek van [naam en voornamen eiser, of statutaire naam], wonende / gevestigd te [woonplaats],' }
    case '4':
      return { tekst: '[naam en voornamen gedaagde, of statutaire naam], wonende / gevestigd te [woonplaats], aan [adres],' }
    case '7':
      return handel
        ? { tekst: 'te dezer zake woonplaats kiezende te [plaats] aan [adres], ten kantore van [naam advocaat], advocaat, die door eiser wordt gesteld en als zodanig zal optreden;' }
        : { tekst: 'te dezer zake woonplaats kiezende te [plaats] aan [adres]' + (o.gemachtigde ? ', ten kantore van de gemachtigde [naam gemachtigde];' : ';') }
    case '8':
      return handel
        ? { tekst: 'Eiser stelt tot advocaat mr. [naam], kantoorhoudende te [plaats] aan [adres, postcode],' }
        : { tekst: 'Eiser procedeert bij gemachtigde [naam], kantoorhoudende te [plaats] aan [adres, postcode],' }
    case '9':
      return { tekst: '', toelichting: 'De eis en de gronden schrijft De Rol niet: dat blijft het werk van de advocaat.' }
    case '10':
      return { tekst: `de rechtbank ${rb}${handel ? ', team handel' : ', team kanton'}, zittingsplaats [plaats], [adres zittingsplaats]. [Alleen als in die zittingsplaats geen stukken kunnen worden ingediend: stukken kunnen worden ingediend bij [adres].]` }
    case '11': {
      const rol = voorgesteldeRoldatum(betekening, o)
      const wanneer = betekendBekend ? `de betekening op ${lang(betekening)}` : `betekening vandaag (${lang(betekening)})`
      return handel
        ? {
            tekst: `OM: op woensdag ${lang(rol).replace(/^woensdag /, '')}, des voormiddags om 10.00 uur, niet in persoon, maar vertegenwoordigd door een advocaat, te verschijnen ter openbare terechtzitting van de rechtbank ${rb}, team handel, zittingsplaats [plaats], [adres];`,
            toelichting: `Eerste woensdag die past bij de termijn van dagvaarding, uitgaande van ${wanneer}. Controleer de rolkalender van de rechtbank.`,
          }
        : {
            tekst: `OM: op [dag] ${lang(rol)} of later, om [uur] uur, te verschijnen ter openbare terechtzitting van de rechtbank ${rb}, team kanton, zittingsplaats [plaats], [adres];`,
            toelichting: `Vroegste roldatum bij ${wanneer}: ${lang(rol)}. De roldagen in kantonzaken verschillen per rechtbank; kies een roldag uit de rolkalender.`,
          }
    }
    case '12':
      return handel
        ? { tekst: 'Gedaagde moet in deze procedure verschijnen vertegenwoordigd door een advocaat.' }
        : { tekst: 'Gedaagde kan in deze procedure in persoon verschijnen of zich laten vertegenwoordigen door een gemachtigde. Gedaagde kan [schriftelijk of mondeling] antwoorden, zoals bepaald in artikel 82, eerste en tweede lid, van het Wetboek van Burgerlijke Rechtsvordering.', toelichting: 'Vul in hoe de gedaagde kan antwoorden volgens art. 82 lid 1 en 2 Rv en de regels van de rechtbank.' }
    case '13':
      return {
        tekst: handel
          ? 'Indien gedaagde niet op de voorgeschreven wijze in het geding verschijnt, of het door verschijning verschuldigde griffierecht niet tijdig voldoet, en de voorgeschreven termijnen en formaliteiten in acht zijn genomen, verleent de rechter verstek tegen gedaagde en wijst hij de vordering toe, tenzij deze hem onrechtmatig of ongegrond voorkomt (artikel 139 Rv).'
          : 'Indien gedaagde niet op de voorgeschreven wijze in het geding verschijnt en de voorgeschreven termijnen en formaliteiten in acht zijn genomen, verleent de rechter verstek tegen gedaagde en wijst hij de vordering toe, tenzij deze hem onrechtmatig of ongegrond voorkomt (artikel 139 Rv).',
      }
    case '14':
      return {
        tekst:
          'Bij verschijning in het geding wordt van gedaagde een griffierecht geheven. Het griffierecht moet worden betaald binnen vier weken, te rekenen vanaf de dag van verschijning. De hoogte van de griffierechten staat in de meest recente bijlage bij de Wet griffierechten burgerlijke zaken, te vinden op [vindplaats, bijvoorbeeld de pagina Griffierecht op www.rechtspraak.nl]. ' +
          'Van een persoon die onvermogend is, wordt een bij of krachtens de wet vastgesteld griffierecht voor onvermogenden geheven, indien hij op het tijdstip waarop het griffierecht wordt geheven heeft overgelegd: 1°. een afschrift van het besluit tot toevoeging, bedoeld in artikel 29 van de Wet op de rechtsbijstand, of indien dit niet mogelijk is ten gevolge van omstandigheden die redelijkerwijs niet aan hem zijn toe te rekenen, een afschrift van de aanvraag als bedoeld in artikel 24, tweede lid, van de Wet op de rechtsbijstand, dan wel 2°. een verklaring van het bestuur van de raad voor rechtsbijstand als bedoeld in artikel 7, derde lid, onderdeel e, van de Wet op de rechtsbijstand waaruit blijkt dat zijn inkomen niet meer bedraagt dan de inkomens, bedoeld in de algemene maatregel van bestuur krachtens artikel 35, tweede lid, van die wet.',
        toelichting: 'Betaaltermijn: Rechtspraak, pagina Griffierecht ("binnen 4 weken", vanaf de verschijning). Vul de vindplaats van de tabel zelf in.',
      }
    case '15':
      return {
        tekst:
          'Gedaagde is verplicht de voor de beslissing van belang zijnde feiten volledig en naar waarheid aan te voeren (artikel 21 Rv). Wordt deze verplichting niet nageleefd, dan kan de rechter daaruit de gevolgtrekking maken die hij geraden acht. Feiten of rechten die door eiser zijn gesteld en door gedaagde niet of niet voldoende zijn betwist, moet de rechter als vaststaand beschouwen, behoudens zijn bevoegdheid bewijs te verlangen (artikel 149 Rv).',
      }
    case '16':
      return { tekst: 'Indien niet alle gedaagden op de voorgeschreven wijze in het geding verschijnen, wordt tussen alle partijen één vonnis gewezen, dat als een vonnis op tegenspraak wordt beschouwd (artikel 140, derde lid, Rv).' }
    case '17':
      return { tekst: 'Van gedaagden die bij dezelfde advocaat verschijnen en gelijkluidende conclusies nemen of gelijkluidend verweer voeren, wordt op basis van artikel 15 van de Wet griffierechten burgerlijke zaken slechts eenmaal een gezamenlijk griffierecht geheven.' }
    case '18':
      return {
        tekst: 'Verweer van gedaagde\nGedaagde heeft tegen de vordering aangevoerd dat [verweren en de gronden daarvoor].\n\nBewijsaanbod\nEiser biedt bewijs aan van de betwiste stellingen, in het bijzonder door [bewijsmiddelen], en door het horen van de volgende getuigen: [namen].',
        toelichting: 'Alleen een kader: de verweren en het bewijsaanbod vul je zelf in.',
      }
    case '19':
      return {
        tekst: 'Eiser stelt zich op het standpunt dat, voor zover de rechter tot het oordeel komt dat eiser een informatieplicht als bedoeld in titel 5, afdeling 2B, van Boek 6 BW heeft geschonden, [standpunt over de sanctie].',
        toelichting: 'Alleen een kader (art. 3.1 onder j procesreglement). Leg ook de algemene voorwaarden over als productie.',
      }
    case '20':
      return { tekst: 'Bij beschikking van [datum] heeft de [voorzieningenrechter / kantonrechter] van de rechtbank ${rb} de termijn van dagvaarding verkort (artikel 117 Rv).', toelichting: 'Zet dit aan het hoofd van het exploot.' }
    default:
      return null
  }
}
