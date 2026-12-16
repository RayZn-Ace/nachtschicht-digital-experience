// Parking rules for BetterPark "Zahlungsaufforderung" checks. Pure module (no Deno/DOM APIs): shared by the
// edge functions and the Vitest regression. All wall times are Europe/Berlin; instants are UTC milliseconds.
export const PARKING_LOCATION = { name: "E center Daigle", address: "Zollamtstraße 28, 67663 Kaiserslautern" };
export const PARKING_LOCATION_LABEL = `${PARKING_LOCATION.name}, ${PARKING_LOCATION.address}`;
const TZ = "Europe/Berlin";
const HOUR = 3_600_000, MIN = 60_000;
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function berlinParts(ms: number): { date: string; time: string } {
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function formatBerlin(ms: number): string {
  const { date, time } = berlinParts(ms);
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}, ${time} Uhr`;
}
export function formatDate(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}`;
}
/** All UTC instants showing this Berlin wall time: none in the spring-forward gap, two in the autumn repeat hour. */
export function berlinToUtcCandidates(date: string, time: string): number[] {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dm || !tm) return [];
  const guess = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]);
  return [2, 1].map((off) => guess - off * HOUR).filter((c) => { const p = berlinParts(c); return p.date === date && p.time === time; });
}
export const berlinToUtc = (date: string, time: string): number | null => berlinToUtcCandidates(date, time)[0] ?? null;
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** Window of one opening evening: 19:00 inclusive on the visit date until 12:00 exclusive the next day. */
export function parkingWindow(visitDate: string): { start: number; end: number } {
  return { start: berlinToUtc(visitDate, "19:00")!, end: berlinToUtc(addDays(visitDate, 1), "12:00")! };
}

export type ReasonCode = "wrong_location" | "not_guest" | "entry_before_window" | "entry_after_window" | "exit_after_window" | "violation_outside_window";
export interface ParkingValue {
  first_name: string; last_name: string; email: string; phone: string | null;
  case_number: string; case_key: string; license_plate: string; plate_country: string;
  location_confirmed: boolean; guest_confirmed: boolean; visit_date: string;
  entry_at: number; exit_at: number; duration_minutes: number | null; exit_source: "duration" | "exit" | "both";
  violation_at: number | null; guest_note: string | null;
}
export type Validation = { ok: true; value: ParkingValue } | { ok: false; fields: Record<string, string> };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, max + 1) : "");
const ALLOWED = new Set(["first_name", "last_name", "email", "phone", "case_number", "license_plate", "plate_country", "location_confirmed", "guest_confirmed",
  "visit_date", "entry_date", "entry_time", "duration", "exit_date", "exit_time", "violation_date", "violation_time", "note", "privacy_accepted"]);

export function normalizeCaseNumber(v: unknown): { display: string; key: string } | null {
  const display = str(v, 60).toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9][A-Z0-9\-\/.]{3,39}$/.test(display)) return null;
  const key = display.replace(/[^A-Z0-9]/g, "");
  return key.length >= 4 ? { display, key } : null;
}
export function normalizePlate(v: unknown): string | null {
  const p = str(v, 20).toUpperCase().replace(/[\s-]+/g, " ");
  return /^[A-ZÄÖÜ0-9][A-ZÄÖÜ0-9 ]{1,13}$/.test(p) && /\d/.test(p) ? p : null;
}

export function validateParking(raw: Record<string, unknown>, nowMs: number): Validation {
  const f: Record<string, string> = {};
  for (const k of Object.keys(raw)) if (!ALLOWED.has(k)) f[k] = "Unbekanntes Feld.";
  const first_name = str(raw.first_name, 100), last_name = str(raw.last_name, 100);
  if (!first_name || first_name.length > 100) f.first_name = "Bitte Vornamen angeben.";
  if (!last_name || last_name.length > 100) f.last_name = "Bitte Nachnamen angeben.";
  const email = str(raw.email, 255).toLowerCase();
  if (email.length > 255 || !/^[^@\s<>,;"']+@[^@\s<>,;"']+\.[^@\s<>,;"']{2,}$/.test(email)) f.email = "Bitte eine gültige E-Mail-Adresse angeben.";
  const phoneRaw = str(raw.phone, 40);
  if (phoneRaw && !/^[+0-9 ()\/-]{5,40}$/.test(phoneRaw)) f.phone = "Bitte eine gültige Telefonnummer angeben oder das Feld leer lassen.";
  const cn = normalizeCaseNumber(raw.case_number);
  if (!cn) f.case_number = "Bitte das Aktenzeichen aus der Zahlungsaufforderung angeben (4–40 Zeichen, Buchstaben/Ziffern).";
  const license_plate = normalizePlate(raw.license_plate);
  if (!license_plate) f.license_plate = "Bitte ein gültiges Kennzeichen angeben.";
  const plate_country = (str(raw.plate_country, 3) || "DE").toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(plate_country)) f.plate_country = "Bitte das Zulassungsland wählen.";
  const yn = (k: string, msg: string): boolean => { if (raw[k] !== "yes" && raw[k] !== "no") f[k] = msg; return raw[k] === "yes"; };
  const location_confirmed = yn("location_confirmed", "Bitte den Standort bestätigen oder verneinen.");
  const guest_confirmed = yn("guest_confirmed", "Bitte angeben, ob Sie an diesem Abend Gast der geöffneten Nachtschicht waren.");
  if (raw.privacy_accepted !== "yes") f.privacy_accepted = "Bitte der Datenweitergabe an BetterPark zustimmen.";
  const note = str(raw.note, 1000);
  if (note.length > 1000) f.note = "Der Hinweis darf höchstens 1000 Zeichen lang sein.";

  const today = berlinParts(nowMs).date;
  const visit_date = str(raw.visit_date, 10);
  if (!berlinToUtc(visit_date, "19:00")) f.visit_date = "Bitte das Datum des Besuchsabends angeben.";
  else if (visit_date > today) f.visit_date = "Das Besuchsdatum liegt in der Zukunft.";
  else if (visit_date < addDays(today, -365)) f.visit_date = "Das Besuchsdatum liegt mehr als ein Jahr zurück.";

  const entryC = berlinToUtcCandidates(str(raw.entry_date, 10), str(raw.entry_time, 5));
  if (!entryC.length) f.entry_time = "Bitte Einfahrtdatum und Uhrzeit vollständig und gültig angeben.";
  const durRaw = str(raw.duration, 6), exitDate = str(raw.exit_date, 10), exitTime = str(raw.exit_time, 5);
  let duration_minutes: number | null = null;
  if (durRaw) {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(durRaw);
    if (!m) f.duration = "Bitte die Parkdauer als HH:MM angeben, z. B. 04:10.";
    else if ((duration_minutes = +m[1] * 60 + +m[2]) <= 0) f.duration = "Die Parkdauer muss größer als 0 sein.";
  }
  const hasExit = !!(exitDate || exitTime);
  const exitC = hasExit ? berlinToUtcCandidates(exitDate, exitTime) : [];
  if (hasExit && !exitC.length) f.exit_time = "Bitte Ausfahrtdatum und Uhrzeit vollständig und gültig angeben.";
  if (!durRaw && !hasExit) f.duration = "Bitte die Parkdauer laut Schreiben oder Ausfahrtdatum und Uhrzeit angeben.";

  let entry_at = 0, exit_at = 0;
  if (entryC.length && !f.duration && !f.exit_time) {
    // Autumn repeat hour: prefer the reading that is consistent with the other values, else the earlier instant.
    let best: { e: number; x: number; diff: number } | null = null;
    for (const e of entryC) {
      const computed = duration_minutes != null ? e + duration_minutes * MIN : null;
      for (const x of exitC.length ? exitC : [computed!]) {
        const diff = computed != null ? Math.abs(computed - x) : 0;
        if (x > e && (!best || diff < best.diff)) best = { e, x, diff };
      }
    }
    if (!best) f.exit_time = "Die Ausfahrt muss nach der Einfahrt liegen.";
    else if (best.diff > MIN) f.exit_time = "Parkdauer und Ausfahrt passen nicht zur Einfahrt. Bitte die Angaben mit dem Schreiben vergleichen.";
    else { entry_at = best.e; exit_at = best.x; }
    if (best && !f.exit_time && exit_at > nowMs + 5 * MIN) f[hasExit ? "exit_time" : "duration"] = "Die Ausfahrt liegt in der Zukunft.";
  }
  const vDate = str(raw.violation_date, 10), vTime = str(raw.violation_time, 5);
  let violation_at: number | null = null;
  if (vDate || vTime) {
    const vc = berlinToUtcCandidates(vDate, vTime);
    if (!vc.length) f.violation_time = "Bitte Datum und Uhrzeit des Parkverstoßes vollständig angeben oder beide Felder leer lassen.";
    else if (exit_at) {
      violation_at = vc.find((v) => v >= entry_at - MIN && v <= exit_at + MIN) ?? null;
      if (violation_at == null) f.violation_time = "Der angegebene Parkverstoß liegt nicht innerhalb des Parkvorgangs.";
    }
  }
  if (Object.keys(f).length) return { ok: false, fields: f };
  return { ok: true, value: { first_name, last_name, email, phone: phoneRaw || null, case_number: cn!.display, case_key: cn!.key,
    license_plate: license_plate!, plate_country, location_confirmed, guest_confirmed, visit_date, entry_at, exit_at, duration_minutes,
    exit_source: durRaw && hasExit ? "both" : durRaw ? "duration" : "exit", violation_at, guest_note: note || null } };
}

export function evaluateParking(v: Pick<ParkingValue, "location_confirmed" | "guest_confirmed" | "visit_date" | "entry_at" | "exit_at" | "violation_at">): { decision: "eligible" | "rejected"; reasons: ReasonCode[] } {
  const w = parkingWindow(v.visit_date), reasons: ReasonCode[] = [];
  if (!v.location_confirmed) reasons.push("wrong_location");
  if (!v.guest_confirmed) reasons.push("not_guest");
  if (v.entry_at < w.start) reasons.push("entry_before_window");
  else if (v.entry_at >= w.end) reasons.push("entry_after_window");
  if (v.exit_at >= w.end && v.entry_at < w.end) reasons.push("exit_after_window");
  if (v.violation_at != null && (v.violation_at < w.start || v.violation_at >= w.end)) reasons.push("violation_outside_window");
  return { decision: reasons.length ? "rejected" : "eligible", reasons };
}

export function reasonText(code: string, v: { visit_date: string; entry_at: number; exit_at: number; violation_at: number | null }): string {
  const visit = formatDate(v.visit_date), next = formatDate(addDays(v.visit_date, 1));
  switch (code) {
    case "wrong_location": return `Der Parkvorgang fand nicht auf dem Parkplatz ${PARKING_LOCATION_LABEL} statt.`;
    case "not_guest": return "Sie haben nicht bestätigt, an diesem Abend Gast der geöffneten Nachtschicht gewesen zu sein.";
    case "entry_before_window": return `Die Einfahrt (${formatBerlin(v.entry_at)}) liegt vor 19:00 Uhr am Besuchsabend ${visit}.`;
    case "entry_after_window": return `Die Einfahrt (${formatBerlin(v.entry_at)}) liegt nicht im Parkfenster des Besuchsabends ${visit} (19:00 Uhr bis vor 12:00 Uhr am ${next}).`;
    case "exit_after_window": return `Die Ausfahrt (${formatBerlin(v.exit_at)}) liegt nicht vor 12:00 Uhr am Folgetag (${next}).`;
    case "violation_outside_window": return `Der angegebene Parkverstoß (${v.violation_at != null ? formatBerlin(v.violation_at) : "–"}) liegt außerhalb des Parkfensters von 19:00 Uhr bis vor 12:00 Uhr am Folgetag.`;
    default: return "Die Angaben erfüllen die Parkbedingungen nicht.";
  }
}

export type Sniffed = { mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; ext: string };
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Real file type from content, never from the client-supplied name or MIME type. */
export function sniffUpload(b: Uint8Array): Sniffed | null {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  const tail = new TextDecoder("latin1").decode(b.subarray(Math.max(0, b.length - 1024)));
  if (b.length >= 4 && at(0, 0xff, 0xd8, 0xff) && at(b.length - 2, 0xff, 0xd9)) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 24 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) && tail.includes("IEND")) return { mime: "image/png", ext: "png" };
  if (b.length >= 16 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: "image/webp", ext: "webp" };
  if (b.length >= 32 && at(0, 0x25, 0x50, 0x44, 0x46, 0x2d) && tail.includes("%%EOF")) return { mime: "application/pdf", ext: "pdf" };
  return null;
}
