import { registerSW } from "virtual:pwa-register";
import { isPreviewHost, shouldApplyUpdate, shouldReloadForChunkError } from "./pwaUpdate";

export async function setupPwaUpdates(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  let inIframe = false;
  try { inIframe = window.self !== window.top; } catch { inIframe = true; }

  window.addEventListener("vite:preloadError", (e) => {
    if (shouldReloadForChunkError(sessionStorage)) { e.preventDefault(); window.location.reload(); }
  });

  if (isPreviewHost(window.location.hostname, inIframe)) {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(regs.map((r) => r.unregister()));
    return;
  }

  let pending = false;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { pending = true; if (shouldApplyUpdate(document.visibilityState)) void updateSW(true); },
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => { void reg.update().catch(() => {}); }, 30 * 60_000); },
  });
  document.addEventListener("visibilitychange", () => {
    if (pending && shouldApplyUpdate(document.visibilityState)) void updateSW(true);
  });
}
