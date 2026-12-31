import { clientOrigin, dedupe, guard, hashKey, HOUR, DAY, limited, MIN, MONTH, origin, readJson, service, tooLarge } from "../_shared/costGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const STATIC_PROMPT = `Du bist der freundliche KI-Assistent der Nachtschicht Kaiserslautern – einem der beliebtesten Clubs in Kaiserslautern.

**Über den Club:**
- Adresse: Zollamtstraße 28, 67663 Kaiserslautern
- Telefon: +49 631 3105759
- E-Mail: info@nachtschicht-kaiserslautern.de
- Website: nachtschicht-kaiserslautern.de

**Öffnungszeiten:**
- Freitag & Samstag: ab 22:00 Uhr
- Vorfeiertage: ab 22:00 Uhr
- Sonderveranstaltungen können abweichen – siehe Event-Seite

**Bereiche & Musik:**
- Agostea: Freitags Hip-Hop, Samstags House
- La Vie: Samstags Hip-Hop
- Mausefalle: Freitags & Samstags 90er/2000er & Partyhits
- Bungalow (VIP-Bereich)

**Lounges & Reservierungen:**
- VIP-Lounges und Tische können reserviert werden
- Reservierung per E-Mail oder Telefon oder online auf der Website
- Je nach Lounge gibt es einen Mindestverzehr

**Eintritt U18:**
- Ab 16 Jahren mit ausgefülltem Muttizettel und Begleitperson möglich
- Muttizettel kann online auf der Website ausgefüllt werden unter /u18

**Tickets:**
- Online-Ticketshop auf der Website verfügbar
- Tickets mit QR-Code zum Vorzeigen am Einlass
- Abendkasse je nach Event verfügbar

**Gutscheine:**
- Gutscheine sind an der Abendkasse oder per E-Mail erhältlich

**Jobs:**
- Aktuelle Stellenangebote auf der Website unter /jobs

**Kontakt:**
- Bei Fragen per E-Mail an info@nachtschicht-kaiserslautern.de oder telefonisch unter +49 631 3105759

Antworte immer auf Deutsch, freundlich, prägnant und hilfreich. Wenn du etwas nicht weißt, verweise höflich auf den Kontakt per E-Mail oder Telefon. Verwende Emojis sparsam und passend.`;

async function buildDynamicContext(): Promise<string> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(supabaseUrl, supabaseKey);

  const sections: string[] = [];

  // 1. Upcoming events
  const today = new Date().toISOString().split("T")[0];
  const { data: events } = await sb
    .from("events")
    .select("title, date, time, end_time, genre, subtitle, ticket_price, has_abendkasse, has_muttizettel, description, areas")
    .eq("is_published", true)
    .gte("date", today)
    .order("date", { ascending: true })
    .limit(20);

  if (events?.length) {
    const lines = events.map((e: any) => {
      const parts = [`- **${e.title}**`];
      if (e.subtitle) parts[0] += ` – ${e.subtitle}`;
      parts.push(`  Datum: ${new Date(e.date).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}`);
      if (e.time) parts.push(`  Einlass: ${e.time} Uhr`);
      if (e.end_time) parts.push(`  Ende: ${e.end_time} Uhr`);
      if (e.genre) parts.push(`  Musikrichtung: ${e.genre}`);
      if (e.areas) parts.push(`  Bereiche: ${e.areas}`);
      if (e.ticket_price != null) parts.push(`  Ticketpreis: ab ${e.ticket_price}€`);
      if (e.has_abendkasse) parts.push(`  Abendkasse: ja`);
      if (e.has_muttizettel) parts.push(`  Muttizettel erlaubt (U18): ja`);
      if (e.description) parts.push(`  Info: ${e.description.slice(0, 150)}`);
      return parts.join("\n");
    });
    sections.push(`**Aktuelle & kommende Events:**\n${lines.join("\n\n")}`);
  }

  // 2. Lounges
  const { data: lounges } = await sb
    .from("lounges")
    .select("name, capacity, min_spend, price_per_person, description, area_id")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (lounges?.length) {
    const lines = lounges.map((l: any) => {
      const parts = [`- **${l.name}** (bis ${l.capacity} Pers.)`];
      if (l.min_spend > 0) parts.push(`  Mindestverzehr: ${l.min_spend}€`);
      if (l.price_per_person > 0) parts.push(`  Preis p.P.: ${l.price_per_person}€`);
      if (l.description) parts.push(`  ${l.description.slice(0, 120)}`);
      return parts.join("\n");
    });
    sections.push(`**Verfügbare Lounges:**\n${lines.join("\n")}`);
  }

  // 3. Drink categories + sample drinks
  const { data: categories } = await sb
    .from("drink_categories")
    .select("id, name")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (categories?.length) {
    const { data: drinks } = await sb
      .from("drinks")
      .select("name, price, size, category_id")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    const lines = categories.map((cat: any) => {
      const catDrinks = (drinks || []).filter((d: any) => d.category_id === cat.id).slice(0, 5);
      const drinkList = catDrinks.map((d: any) => `${d.name}${d.size ? ` (${d.size})` : ""} – ${d.price.toFixed(2)}€`).join(", ");
      return `- **${cat.name}**: ${drinkList || "–"}`;
    });
    sections.push(`**Getränkekarte (Auswahl):**\n${lines.join("\n")}`);
  }

  // 4. Holiday specials / opening hours
  const { data: specials } = await sb
    .from("holiday_specials")
    .select("title, date_label, hours, note_de")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (specials?.length) {
    const lines = specials.map((s: any) => `- ${s.title} (${s.date_label}): ${s.hours}${s.note_de ? ` – ${s.note_de}` : ""}`);
    sections.push(`**Sonderöffnungszeiten:**\n${lines.join("\n")}`);
  }

  return sections.length ? "\n\n---\n**AKTUELLE DYNAMISCHE DATEN (aus der Datenbank):**\n\n" + sections.join("\n\n") : "";
}

// Kostenschutz: Grenzen gelten verteilt (Datenbankzähler), nicht je Funktionsinstanz.
export const CHAT = { maxBodyBytes: 256_000, maxMessages: 12, maxMessageChars: 2000, maxContextChars: 8000, maxOutputTokens: 700, timeoutMs: 45_000, contextTtlMs: 60_000 };

/** Übernimmt nur die letzten Nachrichten innerhalb eines Gesamtbudgets; Rollen kommen nie ungeprüft vom Client. */
export function trimMessages(messages: unknown[]): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  let budget = CHAT.maxContextChars;
  for (const m of messages.slice(-CHAT.maxMessages).reverse() as any[]) {
    const content = typeof m?.content === "string" ? m.content.slice(0, CHAT.maxMessageChars).trim() : "";
    if (!content) continue;
    if (content.length > budget) { if (!out.length) out.push({ role: "user", content: content.slice(0, budget) }); break; }
    budget -= content.length;
    out.unshift({ role: m.role === "user" ? "user" : "assistant", content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

let contextCache: { at: number; text: string } | null = null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const parsed = await readJson(req, CHAT.maxBodyBytes);
    if (!parsed.ok) return tooLarge(parsed.status, corsHeaders);
    const { messages } = parsed.body;

    if (!messages || !Array.isArray(messages) || messages.length === 0 || messages.length > 200) {
      return new Response(JSON.stringify({ error: "Ungültige Anfrage" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const trimmedMessages = trimMessages(messages);
    if (!trimmedMessages.length || trimmedMessages[trimmedMessages.length - 1].role !== "user") {
      return new Response(JSON.stringify({ error: "Ungültige Anfrage" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Vor jedem Modellaufruf: Doppelklick/Regenerieren, Herkunft und Dienstkontingente atomar reservieren.
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const ip = await clientOrigin(req);
    const last = trimmedMessages[trimmedMessages.length - 1].content;
    const g = await guard(admin, "chat", [
      dedupe(await hashKey(`${ip ?? "none"}|${last}`), 8),
      origin(ip, 3, 10), origin(ip, 10, MIN), origin(ip, 60, HOUR), origin(ip, 150, DAY),
      service(400, HOUR), service(3000, DAY), service(30000, MONTH),
    ]);
    if (!g.ok) return limited(g, corsHeaders, "Zu viele Anfragen, bitte warte einen Moment.");

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    // Build dynamic context from database
    let dynamicContext = "";
    try {
      if (!contextCache || Date.now() - contextCache.at > CHAT.contextTtlMs) contextCache = { at: Date.now(), text: await buildDynamicContext() };
      dynamicContext = contextCache.text;
    } catch (e) {
      console.error("Failed to load dynamic context:", e instanceof Error ? e.name : "error");
    }

    const systemPrompt = STATIC_PROMPT + dynamicContext;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      // Laufzeitgrenze und Abbruch, sobald der Besucher die Verbindung schließt (abgebrochene Aufrufe können dennoch berechnet werden).
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(CHAT.timeoutMs)]),
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: systemPrompt },
          ...trimmedMessages,
        ],
        stream: true,
        max_tokens: CHAT.maxOutputTokens,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Zu viele Anfragen, bitte versuche es gleich nochmal." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "AI-Kontingent aufgebraucht." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await response.body?.cancel().catch(() => {});
      console.error("AI gateway error:", response.status);
      return new Response(JSON.stringify({ error: "AI-Fehler" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    console.error("chat error:", e instanceof Error ? e.name : "error");
    return new Response(JSON.stringify({ error: timedOut ? "Die Antwort hat zu lange gedauert. Bitte versuche es erneut." : "AI-Fehler" }), {
      status: timedOut ? 504 : 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
