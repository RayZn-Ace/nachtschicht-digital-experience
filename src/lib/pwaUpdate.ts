// Safe service-worker update handling: a new version is applied only while the page is hidden
// (never during an active scan, checkout or form) and never in Lovable preview/iframes.
// Offline scanner queues live in localStorage and survive the reload.

export function isPreviewHost(host: string, inIframe: boolean): boolean {
  return inIframe || host.startsWith("id-preview--") || host.endsWith(".lovableproject.com") || host === "localhost" || host === "127.0.0.1";
}

/** Apply a waiting update only when nobody is looking at the page. */
export function shouldApplyUpdate(visibility: DocumentVisibilityState): boolean {
  return visibility === "hidden";
}

/** One automatic reload per session for a missing (outdated) chunk; prevents reload loops. */
export function shouldReloadForChunkError(storage: Pick<Storage, "getItem" | "setItem">, now = Date.now()): boolean {
  const last = Number(storage.getItem("ns_chunk_reload_at") || 0);
  if (now - last < 5 * 60_000) return false;
  storage.setItem("ns_chunk_reload_at", String(now));
  return true;
}

