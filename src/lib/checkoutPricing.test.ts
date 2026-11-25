import { describe, it, expect } from "vitest";
import { priceOrder, safeRedirectUrl } from "../../supabase/functions/_shared/checkoutPricing";

const ev = { ticket_price: 10, fee_enabled: true, fee_type: "per_ticket", fee_mode: "fixed", fee_amount: 1.5, insurance_enabled: true, insurance_amount: 2 };
const tt = (id: string, price: number) => ({ id, price, fee_override_enabled: false, fee_mode_override: null, fee_amount_override: null });

describe("server checkout pricing", () => {
  it("uses database prices, fees and insurance", () => {
    const o = priceOrder(ev, [{ type: tt("a", 20), quantity: 2 }], null, true);
    expect(o.total).toBe(47); // 40 + 3 fee + 4 insurance
  });
  it("applies percent discount before fees", () => {
    const o = priceOrder(ev, [{ type: tt("a", 20), quantity: 2 }], { discount_type: "percent", discount_value: 50 }, false);
    expect(o.total).toBe(23);
  });
  it("fixed discount never goes below zero tickets value", () => {
    const o = priceOrder({ ...ev, fee_enabled: false }, [{ type: tt("a", 10), quantity: 1 }], { discount_type: "fixed", discount_value: 999 }, false);
    expect(o.total).toBe(0);
  });
  it("ignores insurance when event has none", () => {
    expect(priceOrder({ ...ev, insurance_enabled: false }, [{ type: null, quantity: 1 }], null, true).total).toBe(11.5);
  });
  it("line totals add up to the charged total", () => {
    const o = priceOrder(ev, [{ type: tt("a", 20), quantity: 1 }, { type: tt("b", 15), quantity: 2 }], { discount_type: "fixed", discount_value: 5 }, true);
    expect(o.lines.reduce((s, l) => s + l.total, 0)).toBeCloseTo(o.total, 1);
  });
});
describe("payment redirect allowlist", () => {
  it("accepts own domain and strips query", () => {
    expect(safeRedirectUrl("https://nachtschicht-kaiserslautern.app/tickets/x?a=1")).toBe("https://nachtschicht-kaiserslautern.app/tickets/x");
  });
  it("rejects foreign domains", () => {
    expect(safeRedirectUrl("https://evil.example/tickets")).toBeNull();
    expect(safeRedirectUrl("https://evil.lovable.app/x")).toBeNull();
  });
  it("accepts native app scheme", () => {
    expect(safeRedirectUrl("nachtschicht://payment-return/tickets/1")).toBe("nachtschicht://payment-return/tickets/1");
  });
});
