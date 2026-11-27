import { describe, it, expect } from "vitest";
import { isPreviewHost, shouldApplyUpdate, shouldReloadForChunkError } from "./pwaUpdate";

describe("PWA update safety", () => {
  it("never applies an update while the page is visible (active scan/checkout)", () => {
    expect(shouldApplyUpdate("visible")).toBe(false);
    expect(shouldApplyUpdate("hidden")).toBe(true);
  });
  it("reloads at most once per 5 minutes for stale chunks (no reload loop)", () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(shouldReloadForChunkError(s, 1_000_000)).toBe(true);
    expect(shouldReloadForChunkError(s, 1_000_000 + 60_000)).toBe(false);
    expect(shouldReloadForChunkError(s, 1_000_000 + 6 * 60_000)).toBe(true);
  });
  it("does not register in preview or iframes, but does on live domains", () => {
    expect(isPreviewHost("id-preview--abc.lovable.app", false)).toBe(true);
    expect(isPreviewHost("nachtschicht-kaiserslautern.app", true)).toBe(true);
    expect(isPreviewHost("nachtschicht-kaiserslautern.app", false)).toBe(false);
  });
});
