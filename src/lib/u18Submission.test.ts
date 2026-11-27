import { describe, it, expect } from "vitest";
import { validateU18, isEventOpenForU18 } from "../../supabase/functions/_shared/u18Submission";

const now = new Date("2026-11-27T12:00:00Z");
const base = {
  event_id: "11111111-1111-4111-8111-111111111111",
  parent_name: "Eva Muster", parent_address: "Weg 1", parent_country: "DE", parent_phone: "0151",
  parent_birthday: "1980-01-01", minor_name: "Max Muster", minor_address: "Weg 1", minor_country: "DE",
  minor_phone: "0152", minor_birthday: "2009-06-01", email: "Eva@Example.de",
};

describe("U18 submission validation", () => {
  it("accepts a legitimate parent submission", () => {
    const r = validateU18(base, now);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.row.email).toBe("eva@example.de"); expect(r.row.has_signature).toBe(false); }
  });
  it("rejects minors under 16 and adults", () => {
    expect(validateU18({ ...base, minor_birthday: "2012-01-01" }, now).ok).toBe(false);
    expect(validateU18({ ...base, minor_birthday: "2000-01-01" }, now).ok).toBe(false);
  });
  it("rejects a parent under 18", () => {
    expect(validateU18({ ...base, parent_birthday: "2010-01-01" }, now).ok).toBe(false);
  });
  it("rejects non-image signatures and oversized fields", () => {
    expect(validateU18({ ...base, parent_signature: "javascript:alert(1)" }, now).ok).toBe(false);
    expect(validateU18({ ...base, parent_name: "x".repeat(500) }, now).ok).toBe(false);
  });
  it("ignores client-set id/title fields", () => {
    const r = validateU18({ ...base, id: "evil", event_title: "fake", has_signature: true }, now);
    expect(r.ok && (r.row.id === undefined && r.row.event_title === undefined && r.row.has_signature === false)).toBe(true);
  });
  it("only allows published, current events", () => {
    expect(isEventOpenForU18({ is_published: false, date: "2026-11-28" }, now.getTime())).toBe(false);
    expect(isEventOpenForU18({ is_published: true, date: "2026-11-01" }, now.getTime())).toBe(false);
    expect(isEventOpenForU18({ is_published: true, date: "2026-11-28" }, now.getTime())).toBe(true);
  });
  it("checks real image bytes, not only the declared type", () => {
    const png = "data:image/png;base64," + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0)) + "AAAA";
    const fake = "data:image/png;base64," + btoa("<svg onload=x>");
    expect(validateU18({ ...base, parent_signature: png }, now).ok).toBe(true);
    expect(validateU18({ ...base, parent_signature: fake }, now).ok).toBe(false);
  });
});
