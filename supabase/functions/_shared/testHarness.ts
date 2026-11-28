// Test-only helpers: capture a function's Deno.serve handler without opening a port, and route all outbound fetches to fakes.
export async function loadHandler(modulePath: string): Promise<(req: Request) => Promise<Response>> {
  let captured: ((req: Request) => Promise<Response>) | null = null;
  const orig = Deno.serve;
  Object.defineProperty(Deno, "serve", { configurable: true, writable: true, value: (h: any) => { captured = typeof h === "function" ? h : h.handler; return { finished: Promise.resolve(), shutdown: async () => {}, ref() {}, unref() {}, addr: {} } as any; } });
  try { await import(modulePath); } finally { Object.defineProperty(Deno, "serve", { configurable: true, writable: true, value: orig }); }
  if (!captured) throw new Error("handler not captured");
  return captured;
}

export type Route = (url: URL, init: RequestInit & { headers: Headers }) => Promise<Response> | Response;
export function installFetch(route: Route) {
  const calls: { url: URL; method: string; body: string; headers: Headers }[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const headers = new Headers(init.headers ?? req?.headers);
    const body = typeof init.body === "string" ? init.body : req ? await req.clone().text() : "";
    const method = (init.method ?? req?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body, headers });
    return await route(url, { ...init, method, headers, body, signal: init.signal ?? req?.signal });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

export function captureConsole() {
  const lines: string[] = [];
  const o = { error: console.error, log: console.log, warn: console.warn };
  const rec = (...a: unknown[]) => lines.push(a.map((x) => typeof x === "string" ? x : JSON.stringify(x, Object.getOwnPropertyNames(x ?? {}))).join(" "));
  console.error = rec; console.log = rec; console.warn = rec;
  return { lines, restore: () => Object.assign(console, o) };
}

export const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
export const eqParam = (url: URL, k: string) => url.searchParams.get(k)?.replace(/^eq\./, "");
