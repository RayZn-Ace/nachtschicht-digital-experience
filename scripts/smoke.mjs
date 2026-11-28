// Read-only operations smoke test: GET public pages + public data reads. Never buys, scans or mails.
// Usage: node scripts/smoke.mjs [baseUrl ...]
const bases = process.argv.slice(2).length ? process.argv.slice(2)
  : ["https://nachtschicht-kaiserslautern.app", "https://nachtschicht.smeanet.de", "https://nachtschicht-digital-experience.lovable.app"];
const SUPA = "https://idufpxzvskjrwaslnsco.supabase.co";
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlkdWZweHp2c2tqcndhc2xuc2NvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIzODQxNjcsImV4cCI6MjA4Nzk2MDE2N30.jX7py_9Kb9KWhBWl3EyMsVw4OKVoRE8HRDUakecEJ7c";
let fail = 0;
async function check(name, url, init, ok) {
  const t = Date.now();
  try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) }); const body = await r.text();
    const pass = ok(r, body); if (!pass) fail++; console.log(`${pass ? "OK  " : "FAIL"} ${name} ${r.status} ${Date.now() - t}ms`);
  } catch (e) { fail++; console.log(`FAIL ${name} ${e.message}`); }
}
for (const b of bases) for (const p of ["/", "/events", "/lounges", "/u18"])
  await check(`${b}${p}`, b + p, {}, (r, t) => r.ok && t.includes('id="root"'));
const h = { apikey: ANON, Authorization: `Bearer ${ANON}` };
await check("public events read", `${SUPA}/rest/v1/events?select=id&is_published=eq.true&limit=1`, { headers: h }, (r) => r.ok);
await check("lounge availability rpc", `${SUPA}/rest/v1/rpc/get_lounge_availability`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: "{}" }, (r) => r.ok);
await check("anon cannot read tickets", `${SUPA}/rest/v1/tickets?select=id&limit=1`, { headers: h }, (r, t) => !r.ok || t.trim() === "[]");
await check("anon cannot read u18 forms", `${SUPA}/rest/v1/u18_forms?select=id&limit=1`, { headers: h }, (r, t) => !r.ok || t.trim() === "[]");
try {
  const r = await fetch(`${SUPA}/rest/v1/events?select=id&is_published=eq.true&order=date.desc&limit=1`, { headers: h, signal: AbortSignal.timeout(15000) });
  const [event] = r.ok ? await r.json() : [];
  if (!event) { fail++; console.log("FAIL no public event for availability read"); }
  else await check("public ticket availability aggregates only", `${SUPA}/rest/v1/rpc/get_ticket_availability`, {
    method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ p_event_id: event.id }),
  }, (response, body) => {
    const a = JSON.parse(body);
    return response.ok && a?.event_id === event.id && Array.isArray(a.types)
      && Object.keys(a).sort().join() === "as_of,event_id,next_expiry,remaining,types"
      && a.types.every((t) => Object.keys(t).sort().join() === "id,remaining");
  });
} catch { fail++; console.log("FAIL public availability read"); }
process.exit(fail ? 1 : 0);
