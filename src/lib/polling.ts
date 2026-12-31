// Gemeinsame Regeln für wiederkehrende Abfragen: Zufallsanteil gegen Gleichtakt vieler Besucher,
// wachsende Abstände nach Fehlern oder ohne Ergebnis, Pause bei unsichtbarem Tab.
export const withJitter = (ms: number, rand: () => number = Math.random) => Math.round(ms * (1 + 0.2 * rand()));
export const backoffDelay = (baseMs: number, attempt: number, maxMs: number, rand: () => number = Math.random) =>
  withJitter(Math.min(maxMs, baseMs * 1.5 ** Math.max(0, attempt)), rand);
export const tabVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
