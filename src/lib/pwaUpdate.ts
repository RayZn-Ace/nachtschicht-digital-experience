// Update-safety rules for the installed app. A new version is applied only when no operation is open:
// no payment redirect pending, no active scan/camera, no unsynced offline check-ins, no half-filled form.
// Switching tabs/apps (e.g. to a bank or Mollie app) is never a trigger to update.

export const PAYMENT_KEY = "ns_payment_pending_at";
export const SCANNER_QUEUE_KEY = "nachtschicht_offline_checkins";
const PAYMENT_HOLD_MS = 2 * 60 * 60_000;

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const locks = new Map<string, number>();

/** Marks an open operation (scan, checkout request, dirty form). Returns a release function. */
export function acquireBusy(reason: string): () => void {
  locks.set(reason, (locks.get(reason) || 0) + 1);
  let done = false;
  return () => {
    if (done) return; done = true;
    const n = (locks.get(reason) || 1) - 1;
    if (n <= 0) locks.delete(reason); else locks.set(reason, n);
  };
}
export function activeLocks(): string[] { return [...locks.keys()]; }

export function markPaymentRedirect(store: KV = localStorage, now = Date.now()) { try { store.setItem(PAYMENT_KEY, String(now)); } catch { /* ignore */ } }
export function clearPaymentRedirect(store: KV = localStorage) { try { store.removeItem(PAYMENT_KEY); } catch { /* ignore */ } }

export interface UpdateState { locks: string[]; paymentPendingAt: number | null; queuedCheckIns: number; now: number }

export function readUpdateState(store: KV = localStorage, now = Date.now()): UpdateState {
  let queued = 0;
  try { queued = (JSON.parse(store.getItem(SCANNER_QUEUE_KEY) || "[]") as unknown[]).length; } catch { queued = 1; } // unreadable queue = unsafe
  const p = Number(store.getItem(PAYMENT_KEY) || 0);
  return { locks: activeLocks(), paymentPendingAt: p || null, queuedCheckIns: queued, now };
}

/** True only when reloading cannot interrupt anything. When unsure: false (update waits for the next safe start). */
export function isSafeToReload(s: UpdateState): boolean {
  if (s.locks.length > 0) return false;
  if (s.queuedCheckIns > 0) return false;
  if (s.paymentPendingAt && s.now - s.paymentPendingAt < PAYMENT_HOLD_MS) return false;
  return true;
}

export function isPreviewHost(host: string, inIframe: boolean): boolean {
  const h = host.toLowerCase();
  return inIframe || /^(id-preview|preview)(-[a-z0-9]+)?--/.test(h) || h.endsWith(".lovableproject.com") || h === "lovableproject.com" || h === "localhost" || h === "127.0.0.1";
}

/** One automatic reload per 5 minutes for a missing (outdated) chunk, and only when safe; prevents loops. */
export function shouldReloadForChunkError(store: Pick<Storage, "getItem" | "setItem">, safe: boolean, now = Date.now()): boolean {
  if (!safe) return false;
  const last = Number(store.getItem("ns_chunk_reload_at") || 0);
  if (now - last < 5 * 60_000) return false;
  store.setItem("ns_chunk_reload_at", String(now));
  return true;
}
