import { describe, it, expect } from "vitest";
import { acquireBusy, isPreviewHost, isSafeToReload, markPaymentRedirect, readUpdateState, shouldReloadForChunkError, SCANNER_QUEUE_KEY } from "./pwaUpdate";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe("PWA update safety", () => {
  it("does not update while the guest switched to the payment/bank app", () => {
    const s = mem(); markPaymentRedirect(s, 1000);
    expect(isSafeToReload(readUpdateState(s, 1000 + 60_000))).toBe(false);
    expect(isSafeToReload(readUpdateState(s, 1000 + 3 * 3600_000))).toBe(true);
  });
  it("does not update during a running scan", () => {
    const release = acquireBusy("scanner");
    expect(isSafeToReload(readUpdateState(mem()))).toBe(false);
    release();
    expect(isSafeToReload(readUpdateState(mem()))).toBe(true);
  });
  it("does not update while offline check-ins are unsynced (or unreadable)", () => {
    const s = mem(); s.setItem(SCANNER_QUEUE_KEY, JSON.stringify([{ id: "x" }]));
    expect(isSafeToReload(readUpdateState(s))).toBe(false);
    s.setItem(SCANNER_QUEUE_KEY, "{broken");
    expect(isSafeToReload(readUpdateState(s))).toBe(false);
  });
  it("chunk error reloads only when safe and at most once per 5 minutes", () => {
    const s = mem();
    expect(shouldReloadForChunkError(s, false, 1_000_000)).toBe(false);
    expect(shouldReloadForChunkError(s, true, 1_000_000)).toBe(true);
    expect(shouldReloadForChunkError(s, true, 1_000_000 + 60_000)).toBe(false);
  });
  it("never registers in preview or iframes, but does on live domains", () => {
    expect(isPreviewHost("id-preview--abc.lovable.app", false)).toBe(true);
    expect(isPreviewHost("nachtschicht-kaiserslautern.app", true)).toBe(true);
    expect(isPreviewHost("nachtschicht-kaiserslautern.app", false)).toBe(false);
  });
});
