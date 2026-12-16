import { describe, expect, it } from "vitest";
import { berlinToUtc, berlinToUtcCandidates, evaluateParking, formatBerlin, normalizeCaseNumber, parkingWindow, reasonText, sniffUpload, validateParking } from "../../supabase/functions/_shared/parkingRules";
import { BETTERPARK_RECIPIENT, buildParkingMail } from "../../supabase/functions/_shared/parkingMail";

const NOW = Date.UTC(2026, 11, 16, 11, 0); // 16.12.2026 12:00 Berlin
const base = { first_name: "Mia", last_name: "Muster", email: "Mia@Example.invalid", case_number: " syn-2026/0001 ", license_plate: "kl-ns 123", plate_country: "DE",
  location_confirmed: "yes", guest_confirmed: "yes", privacy_accepted: "yes", visit_date: "2026-12-11", entry_date: "2026-12-11", entry_time: "22:30", duration: "04:10" };
const run = (over: Record<string, unknown>, now = NOW) => {
  const v = validateParking({ ...base, ...over }, now);
  if (v.ok === false) throw new Error("invalid: " + JSON.stringify(v.fields));
  return { v: v.value, ...evaluateParking(v.value) };
};
const fields = (over: Record<string, unknown>, now = NOW) => { const v = validateParking({ ...base, ...over }, now); return v.ok === false ? v.fields : {}; };

describe("parking window boundaries (Europe/Berlin)", () => {
  it("18:59 entry is rejected, 19:00 is accepted (inclusive)", () => {
    expect(run({ entry_time: "18:59" })).toMatchObject({ decision: "rejected", reasons: ["entry_before_window"] });
    expect(run({ entry_time: "19:00" }).decision).toBe("eligible");
  });
  it("exit next day 10:00 and 11:59 are accepted; 10:00 is no rejection limit", () => {
    for (const t of ["10:00", "10:01", "11:59"]) expect(run({ duration: "", exit_date: "2026-12-12", exit_time: t }).decision).toBe("eligible");
  });
  it("exit at exactly 12:00 next day is rejected (exclusive)", () => {
    expect(run({ duration: "", exit_date: "2026-12-12", exit_time: "12:00" })).toMatchObject({ decision: "rejected", reasons: ["exit_after_window"] });
    expect(run({ entry_time: "19:00", duration: "17:00" }).reasons).toEqual(["exit_after_window"]);
    expect(run({ entry_time: "19:00", duration: "16:59" }).decision).toBe("eligible");
  });
  it("entry + duration across midnight computes the exit on the next day", () => {
    const r = run({ entry_time: "22:30", duration: "04:10" });
    expect(formatBerlin(r.v.exit_at)).toBe("12.12.2026, 02:40 Uhr");
    expect(r.v.exit_source).toBe("duration");
    expect(r.decision).toBe("eligible");
  });
  it("the sample letter (entry 15:08, duration 4:10) is outside the window", () => {
    const r = run({ entry_time: "15:08", duration: "4:10" });
    expect(formatBerlin(r.v.exit_at)).toBe("11.12.2026, 19:18 Uhr");
    expect(r).toMatchObject({ decision: "rejected", reasons: ["entry_before_window"] });
    expect(reasonText(r.reasons[0], r.v)).toContain("11.12.2026, 15:08 Uhr");
  });
  it("entry after midnight belongs to the previous opening evening; the next evening is another window", () => {
    expect(run({ entry_date: "2026-12-12", entry_time: "01:00", duration: "02:00" }).decision).toBe("eligible");
    expect(run({ entry_date: "2026-12-12", entry_time: "12:00", duration: "00:30" }).reasons).toEqual(["entry_after_window"]);
    expect(run({ entry_date: "2026-12-12", entry_time: "19:30", duration: "01:00" }).reasons).toEqual(["entry_after_window"]);
    expect(run({ entry_time: "23:00", duration: "", exit_date: "2026-12-12", exit_time: "20:00" }).reasons).toEqual(["exit_after_window"]);
  });
  it("location or guest declaration answered with no is stored as a rejection with its reason", () => {
    expect(run({ location_confirmed: "no" }).reasons).toEqual(["wrong_location"]);
    expect(run({ guest_confirmed: "no" }).reasons).toEqual(["not_guest"]);
  });
  it("violation time is an additional check", () => {
    expect(run({ violation_date: "2026-12-12", violation_time: "01:00" }).decision).toBe("eligible");
    expect(run({ entry_time: "18:30", duration: "03:00", violation_date: "2026-12-11", violation_time: "18:45" }).reasons).toEqual(["entry_before_window", "violation_outside_window"]);
    expect(fields({ violation_date: "2026-12-13", violation_time: "13:00" }).violation_time).toMatch(/nicht innerhalb/);
    expect(fields({ violation_date: "2026-12-12" }).violation_time).toBeTruthy();
  });
});

describe("daylight saving time", () => {
  it("window lengths follow real elapsed time", () => {
    const h = (d: string) => { const w = parkingWindow(d); return (w.end - w.start) / 3_600_000; };
    expect(h("2026-12-11")).toBe(17);
    expect(h("2026-03-28")).toBe(16); // spring forward
    expect(h("2026-10-24")).toBe(18); // fall back
  });
  it("duration over the autumn change: 23:00 + 10:00 real hours ends at 08:00, 13:00 real hours hits exactly 11:00", () => {
    const now = Date.UTC(2026, 10, 1);
    const r = run({ visit_date: "2026-10-24", entry_date: "2026-10-24", entry_time: "23:00", duration: "10:00" }, now);
    expect(formatBerlin(r.v.exit_at)).toBe("25.10.2026, 08:00 Uhr");
    expect(run({ visit_date: "2026-10-24", entry_date: "2026-10-24", entry_time: "19:00", duration: "17:59" }, now).decision).toBe("eligible");
    expect(run({ visit_date: "2026-10-24", entry_date: "2026-10-24", entry_time: "19:00", duration: "18:00" }, now).decision).toBe("rejected");
  });
  it("spring gap is not a valid wall time; the repeated autumn hour has two readings and duration picks the consistent one", () => {
    expect(berlinToUtcCandidates("2026-03-29", "02:30")).toHaveLength(0);
    expect(fields({ visit_date: "2026-03-28", entry_date: "2026-03-29", entry_time: "02:30" }, Date.UTC(2026, 3, 5)).entry_time).toBeTruthy();
    expect(berlinToUtcCandidates("2026-10-25", "02:30")).toHaveLength(2);
    const r = run({ visit_date: "2026-10-24", entry_date: "2026-10-25", entry_time: "01:30", duration: "02:00", exit_date: "2026-10-25", exit_time: "02:30" }, Date.UTC(2026, 10, 1));
    expect((r.v.exit_at - r.v.entry_at) / 60000).toBe(120);
    expect(r.v.exit_source).toBe("both");
  });
});

describe("correctable form errors", () => {
  it("missing duration and exit, incomplete exit, contradiction, zero duration", () => {
    expect(fields({ duration: "" }).duration).toMatch(/Parkdauer laut Schreiben oder Ausfahrt/);
    expect(fields({ duration: "", exit_date: "2026-12-12" }).exit_time).toBeTruthy();
    expect(fields({ exit_date: "2026-12-12", exit_time: "05:00" }).exit_time).toMatch(/passen nicht/);
    expect(fields({ exit_date: "2026-12-12", exit_time: "02:40" })).toEqual({});
    expect(fields({ duration: "00:00" }).duration).toBeTruthy();
    expect(fields({ duration: "4h" }).duration).toMatch(/HH:MM/);
    expect(fields({ duration: "", exit_date: "2026-12-11", exit_time: "22:00" }).exit_time).toMatch(/nach der Einfahrt/);
  });
  it("required fields, future dates, unknown fields and privacy consent", () => {
    const f = fields({ first_name: " ", email: "a@b", case_number: "x", license_plate: "??", guest_confirmed: undefined, privacy_accepted: "no", bank_iban: "DE00" });
    expect(Object.keys(f).sort()).toEqual(["bank_iban", "case_number", "email", "first_name", "guest_confirmed", "license_plate", "privacy_accepted"]);
    expect(fields({ visit_date: "2026-12-17", entry_date: "2026-12-17" }).visit_date).toMatch(/Zukunft/);
    expect(fields({ visit_date: "2026-12-15", entry_date: "2026-12-15", entry_time: "23:00", duration: "20:00" }).duration).toMatch(/Zukunft/);
    expect(fields({ phone: "abc" }).phone).toBeTruthy();
    expect(fields({ phone: "+49 631 12345" })).toEqual({});
  });
  it("normalizes Aktenzeichen, plate and email; header characters cannot survive", () => {
    const r = run({});
    expect(r.v).toMatchObject({ case_number: "SYN-2026/0001", case_key: "SYN20260001", license_plate: "KL NS 123", email: "mia@example.invalid" });
    expect(normalizeCaseNumber("ab 12-34")).toEqual({ display: "AB12-34", key: "AB1234" });
    expect(normalizeCaseNumber("A1\r\nBcc: x@y.z")).toBeNull();
    expect(fields({ email: "a@b.de\r\nBcc: x@y.de" }).email).toBeTruthy();
  });
});

describe("mail to BetterPark", () => {
  const r = run({ note: "Bitte <b>prüfen</b>\r\nBcc: evil@example.invalid", violation_date: "2026-12-12", violation_time: "01:00" });
  const row = { ...r.v, entry_at: new Date(r.v.entry_at).toISOString(), exit_at: new Date(r.v.exit_at).toISOString(), violation_at: new Date(r.v.violation_at!).toISOString(), location_label: "E center Daigle, Zollamtstraße 28, 67663 Kaiserslautern" };
  const m = buildParkingMail(row);
  it("fixed recipient, fixed subject with the normalized Aktenzeichen, all case data in the text", () => {
    expect(BETTERPARK_RECIPIENT).toBe("support@betterpark.de");
    expect(m.subject).toBe("Bitte um Stornierung – Aktenzeichen SYN-2026/0001 – Nachtschicht Kaiserslautern");
    for (const s of ["Mia Muster", "KL NS 123 (DE)", "E center Daigle", "11.12.2026", "11.12.2026, 22:30 Uhr", "12.12.2026, 02:40 Uhr", "12.12.2026, 01:00 Uhr", "mia@example.invalid", "Stornierung", "bestätigen"]) expect(m.text).toContain(s);
  });
  it("guest text is escaped in HTML and flattened to one line", () => {
    expect(m.html).toContain("&lt;b&gt;prüfen&lt;/b&gt;");
    expect(m.html).not.toContain("<b>prüfen");
    expect(m.text).not.toMatch(/\nBcc:/);
    expect(buildParkingMail({ ...row, case_number: "X1\r\nBcc: a@b.c" }).subject).not.toMatch(/[\r\n]/);
  });
});

describe("upload type detection by content", () => {
  const bytes = (...x: number[]) => new Uint8Array(x);
  const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  it("accepts real JPEG/PNG/PDF and rejects renamed, truncated or empty files", () => {
    expect(sniffUpload(bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2, 0xff, 0xd9))?.mime).toBe("image/jpeg");
    expect(sniffUpload(pdf)?.mime).toBe("application/pdf");
    expect(sniffUpload(pdf.subarray(0, 20))).toBeNull();
    expect(sniffUpload(bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4))).toBeNull();
    expect(sniffUpload(new TextEncoder().encode("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(sniffUpload(bytes())).toBeNull();
  });
});
it("berlinToUtc handles winter and summer offsets", () => {
  expect(berlinToUtc("2026-12-11", "19:00")).toBe(Date.UTC(2026, 11, 11, 18, 0));
  expect(berlinToUtc("2026-07-10", "19:00")).toBe(Date.UTC(2026, 6, 10, 17, 0));
  expect(berlinToUtc("2026-02-30", "19:00")).toBeNull();
});
