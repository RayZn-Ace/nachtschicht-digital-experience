import { registerSW } from "virtual:pwa-register";
import { toast } from "sonner";
import { clearPaymentRedirect, isPreviewHost, isSafeToReload, readUpdateState, shouldReloadForChunkError } from "./pwaUpdate";

// A waiting service worker also activates by itself once every tab of the app is closed,
// so "next safe start" needs no forced reload.
export async function setupPwaUpdates(): Promise<void> {
  if (typeof window === "undefined") return;
  if (/[?&]payment=/.test(window.location.search)) clearPaymentRedirect();

  window.addEventListener("vite:preloadError", (e) => {
    if (shouldReloadForChunkError(sessionStorage, isSafeToReload(readUpdateState()))) {
      e.preventDefault();
      window.location.reload();
    } else {
      toast.warning("Neue Version verfügbar. Bitte nach Abschluss des aktuellen Vorgangs die Seite neu laden.", { id: "ns-chunk" });
    }
  });

  if (!("serviceWorker" in navigator)) return;
  let inIframe = false;
  try { inIframe = window.self !== window.top; } catch { inIframe = true; }
  if (!import.meta.env.PROD || isPreviewHost(window.location.hostname, inIframe) || /[?&]sw=off/.test(window.location.search)) {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(regs.map((r) => r.unregister()));
    return;
  }

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      toast("Neue Version verfügbar", {
        id: "ns-update",
        duration: Infinity,
        description: "Wird beim nächsten Start übernommen.",
        action: {
          label: "Jetzt aktualisieren",
          onClick: () => {
            if (isSafeToReload(readUpdateState())) void updateSW(true);
            else toast.warning("Bitte erst den laufenden Vorgang (Zahlung, Scan, Formular, Offline-Daten) abschließen.");
          },
        },
      });
    },
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => { void reg.update().catch(() => {}); }, 30 * 60_000); },
  });
}
