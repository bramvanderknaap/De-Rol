// Serverfunctie (Vercel): stelt voor hoe een processtuk korter kan, met Claude.
// Proefversie: alleen voor verzonnen of geanonimiseerde stukken, want de tekst gaat naar Anthropic.
// Claude past niets aan: hij geeft per passage een voorstel, de advocaat kiest wat hij overneemt.
//
// Nodig in Vercel (project de-rol): ANTHROPIC_API_KEY (Abraham zette hem op 8 dec 2026 als 'DeRol'; beide namen werken).
// Optioneel: ANTHROPIC_WORKSPACE_ID (als de sleutel niet aan één werkruimte vastzit) en
// DE_ROL_TOEGANGSCODE (alleen dan wordt om een code gevraagd; Abraham koos op 8 dec 2026 voor geen code).
import Anthropic from "@anthropic-ai/sdk";
import { timingSafeEqual } from "node:crypto";

const MODEL = "claude-opus-5-5";
const MAX_TEKENS = 200_000; // ongeveer 60 pagina's

const SYSTEEM = `Je bent een ervaren redacteur van Nederlandse processtukken in civiele zaken. Je helpt een advocaat een processtuk korter te maken.

Je stelt alleen wijzigingen voor; de advocaat beslist. Je wijzigt de juridische inhoud nooit:
- laat elke stelling, elk verweer, elk bewijsaanbod en de eis of conclusie (het petitum) inhoudelijk staan;
- laat verwijzingen naar producties, wetsartikelen, rechtspraak (ECLI) en randnummers ongemoeid;
- laat citaten, data, bedragen, namen en termijnen exact staan;
- voeg geen nieuwe feiten, argumenten of bronnen toe.

Wat je wel inkort: herhalingen (hetzelfde punt opnieuw gemaakt), wijdlopige of omslachtige formuleringen, overbodige inleidende of afsluitende zinnen, opvulwoorden, en passages die elders in het stuk al volledig staan.

Regels voor je antwoord:
- "origineel" is een letterlijk stuk uit de aangeleverde tekst, teken voor teken gelijk, zodat het teruggevonden kan worden. Kies een zo kort mogelijk stuk dat de wijziging dekt, minimaal een paar woorden.
- "voorstel" is de nieuwe tekst voor dat stuk; een lege tekst betekent schrappen.
- "reden" legt in één korte zin uit waarom, in het Nederlands.
- Wijzigingen overlappen niet en staan in de volgorde van de tekst.
- Komt een passage vaker letterlijk voor, maak "origineel" dan lang genoeg om uniek te zijn, en geef voor elke plek een eigen wijziging.
- Schrijf in dezelfde stijl en aanspreekvorm als het stuk.`;

const SCHEMA = {
  type: "object",
  properties: {
    wijzigingen: {
      type: "array",
      items: {
        type: "object",
        properties: {
          origineel: { type: "string" },
          voorstel: { type: "string" },
          reden: { type: "string" },
        },
        required: ["origineel", "voorstel", "reden"],
        additionalProperties: false,
      },
    },
    toelichting: { type: "string" },
  },
  required: ["wijzigingen", "toelichting"],
  additionalProperties: false,
};

const MATE = {
  licht: "Kort licht in: ongeveer 10 procent minder woorden. Alleen de duidelijkste winst.",
  flink: "Kort flink in: ongeveer 25 procent minder woorden, zonder iets van de juridische inhoud te verliezen.",
};

function codeKlopt(gegeven) {
  const juist = process.env.DE_ROL_TOEGANGSCODE || "";
  if (!juist) return true; // geen code ingesteld: open voor iedereen
  const a = Buffer.from(String(gegeven || "")), b = Buffer.from(juist);
  return a.length === b.length && timingSafeEqual(a, b);
}

const SLEUTEL = () => process.env.ANTHROPIC_API_KEY || process.env.DeRol || "";

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ fout: "alleen POST" });
  if (!SLEUTEL()) return res.status(503).json({ fout: "geen_sleutel", uitleg: "Er is nog geen API-sleutel ingesteld voor De Rol." });

  let body;
  try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; } catch { return res.status(400).json({ fout: "ongeldige aanvraag" }); }
  if (!codeKlopt(body.code)) return res.status(401).json({ fout: "code", uitleg: "De toegangscode klopt niet." });
  const tekst = typeof body.tekst === "string" ? body.tekst : "";
  if (tekst.length < 200) return res.status(400).json({ fout: "kort", uitleg: "Er is te weinig tekst om in te korten." });
  if (tekst.length > MAX_TEKENS) return res.status(413).json({ fout: "lang", uitleg: "Dit stuk is te lang voor de proefversie (meer dan ongeveer 60 pagina's)." });
  const mate = MATE[body.mate] ? body.mate : "licht";

  const client = new Anthropic({
    apiKey: SLEUTEL(),
    defaultHeaders: process.env.ANTHROPIC_WORKSPACE_ID ? { "anthropic-workspace-id": process.env.ANTHROPIC_WORKSPACE_ID } : undefined,
    timeout: 280_000,
    maxRetries: 1,
  });

  const t0 = Date.now();
  try {
    // Streamen voorkomt een time-out bij lange stukken; we wachten op het hele antwoord.
    const antwoord = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 32000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // weigert het model om veiligheidsredenen, dan neemt een ander model het over
        thinking: { type: "adaptive" },
        output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
        system: SYSTEEM,
        messages: [{ role: "user", content: `${MATE[mate]}\n\n<processtuk>\n${tekst}\n</processtuk>` }],
      })
      .finalMessage();

    console.log("Inkorten klaar", JSON.stringify({ model: antwoord.model, stop: antwoord.stop_reason, usage: antwoord.usage, ms: Date.now() - t0 }));
    if (antwoord.stop_reason === "refusal") return res.status(422).json({ fout: "weigering", uitleg: "Het taalmodel wilde dit stuk niet bewerken." });
    if (antwoord.stop_reason === "max_tokens") return res.status(422).json({ fout: "te_veel", uitleg: "Het antwoord werd te lang. Probeer 'licht inkorten' of een kortere tekst." });
    const blok = antwoord.content.find((b) => b.type === "text");
    const data = JSON.parse(blok ? blok.text : "{}");
    return res.status(200).json({ ...data, model: antwoord.model, usage: antwoord.usage, ms: Date.now() - t0 });
  } catch (e) {
    console.log("Inkorten mislukt", e && e.status, e && e.message);
    if (e instanceof Anthropic.AuthenticationError) return res.status(502).json({ fout: "sleutel", uitleg: "De API-sleutel wordt niet geaccepteerd. Is hij verlopen of verkeerd overgenomen?" });
    if (e instanceof Anthropic.PermissionDeniedError) return res.status(502).json({ fout: "toegang", uitleg: "De API-sleutel heeft geen toegang tot dit model of deze werkruimte." });
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ fout: "druk", uitleg: "Te veel aanvragen tegelijk. Probeer het over een minuut opnieuw." });
    if (e instanceof Anthropic.BadRequestError) return res.status(502).json({ fout: "aanvraag", uitleg: /credit balance/i.test(e.message) ? "Het tegoed bij Anthropic is op." : "Het taalmodel weigerde de aanvraag: " + e.message });
    if (e instanceof Anthropic.APIConnectionTimeoutError) return res.status(504).json({ fout: "tijd", uitleg: "Het taalmodel deed er te lang over. Probeer 'licht inkorten' of een kortere tekst." });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ fout: "api", uitleg: `Fout bij Anthropic (${e.status}): ${e.message}` });
    if (e instanceof SyntaxError) return res.status(502).json({ fout: "antwoord", uitleg: "Het antwoord van het taalmodel was onleesbaar. Probeer het opnieuw." });
    return res.status(500).json({ fout: "onbekend", uitleg: String(e && e.message ? e.message : e) });
  }
}
