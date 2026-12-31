import { createClient } from "npm:@supabase/supabase-js@2";
import { clientOrigin, guard, HOUR, DAY, limited, MIN, MONTH, origin, readJson, service, tooLarge } from "../_shared/costGuard.ts";

// Kostenschutz: Eingabe vor dem Modellaufruf begrenzen, Ausgabe und Laufzeit beim Anbieter deckeln.
export const TRANSLATE = { maxBodyBytes: 200_000, maxTexts: 30, maxTextChars: 8000, maxTotalChars: 40_000, maxOutputTokens: 12_000, timeoutMs: 40_000, langs: { en: "English" } as Record<string, string> };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const parsed = await readJson(req, TRANSLATE.maxBodyBytes);
    if (!parsed.ok) return tooLarge(parsed.status, corsHeaders);
    const { texts, targetLang } = parsed.body;
    const bad = (error: string, status = 400) => new Response(JSON.stringify({ error }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    if (!texts || !Array.isArray(texts) || texts.length === 0) return bad("texts array required");
    const language = TRANSLATE.langs[String(targetLang)];
    if (!language) return bad("unsupported targetLang");
    if (texts.length > TRANSLATE.maxTexts || texts.some((x: unknown) => typeof x !== "string" || x.length > TRANSLATE.maxTextChars)
      || texts.reduce((n: number, x: string) => n + x.length, 0) > TRANSLATE.maxTotalChars) return bad("texts too large", 413);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const ip = await clientOrigin(req);
    const g = await guard(admin, "translate", [
      origin(ip, 20, MIN), origin(ip, 200, HOUR), origin(ip, 600, DAY),
      service(600, HOUR), service(5000, DAY), service(50000, MONTH),
    ]);
    if (!g.ok) return limited(g, corsHeaders);

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      throw new Error("LOVABLE_API_KEY is not configured");
    }

    // Build a numbered list for batch translation
    const numberedTexts = texts.map((t: string, i: number) => `[${i}] ${t}`).join("\n");

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(TRANSLATE.timeoutMs)]),
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        messages: [
          {
            role: "system",
            content: `You are a professional translator for a nightclub website called "Nachtschicht Kaiserslautern". Translate the following German texts to ${language}. 

RULES:
- Keep brand names, event names, DJ names, and proper nouns UNCHANGED
- Keep the tone fun, casual and nightlife-appropriate
- Return ONLY a JSON array of translated strings in the same order
- If a text is already in the target language, return it unchanged
- Do NOT add numbering, explanations, or extra formatting
- Return valid JSON array like: ["translated1", "translated2", ...]`,
          },
          {
            role: "user",
            content: numberedTexts,
          },
        ],
        max_tokens: TRANSLATE.maxOutputTokens,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Payment required" }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await response.body?.cancel().catch(() => {});
      console.error("AI gateway error:", response.status);
      throw new Error("Translation failed");
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "[]";

    // Extract JSON array from response
    let translations: string[];
    try {
      // Try to find JSON array in the response
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      translations = jsonMatch ? JSON.parse(jsonMatch[0]) : texts;
      if (!Array.isArray(translations)) translations = texts;
      translations = translations.slice(0, texts.length).map((x, i) => typeof x === "string" ? x : texts[i]);
    } catch {
      console.error("Failed to parse translations");
      translations = texts; // fallback to original
    }

    // Ensure same length
    while (translations.length < texts.length) {
      translations.push(texts[translations.length]);
    }

    return new Response(JSON.stringify({ translations }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("translate error:", e instanceof Error ? e.name : "error");
    return new Response(
      JSON.stringify({ error: "Translation failed" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
