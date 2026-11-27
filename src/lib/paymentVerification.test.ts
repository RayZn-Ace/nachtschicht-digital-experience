import { describe, it, expect } from "vitest";
import { loungeCharge, loungePaymentMatches, ticketPaymentMatches } from "../../supabase/functions/_shared/paymentVerification";

const rows = [{ total_price: 20, fee_amount: 1.5 }, { total_price: 20, fee_amount: 1.5 }];
describe("Mollie webhook payment matching", () => {
  it("accepts the exact server-set total in EUR", () => {
    expect(ticketPaymentMatches({ amount: { value: "43.00", currency: "EUR" }, metadata: { expected_total: "43.00" } }, rows, 2)).toBe(true);
  });
  it("rejects a lower amount, other currency or missing tickets", () => {
    expect(ticketPaymentMatches({ amount: { value: "0.01", currency: "EUR" }, metadata: { expected_total: "43.00" } }, rows, 2)).toBe(false);
    expect(ticketPaymentMatches({ amount: { value: "43.00", currency: "USD" }, metadata: { expected_total: "43.00" } }, rows, 2)).toBe(false);
    expect(ticketPaymentMatches({ amount: { value: "43.00", currency: "EUR" }, metadata: { expected_total: "43.00" } }, rows, 3)).toBe(false);
  });
  it("legacy payments without expected_total must cover stored rows", () => {
    expect(ticketPaymentMatches({ amount: { value: "43.00", currency: "EUR" }, metadata: {} }, rows, 2)).toBe(true);
    expect(ticketPaymentMatches({ amount: { value: "10.00", currency: "EUR" }, metadata: {} }, rows, 2)).toBe(false);
  });
  it("lounge deposit is fixed server-side (50 € + 4,25 %)", () => {
    expect(loungeCharge("guaranteed")?.total).toBe(52.13);
    expect(loungeCharge("vip")).toBeNull();
    expect(loungePaymentMatches({ amount: { value: "52.13", currency: "EUR" } }, "guaranteed")).toBe(true);
    expect(loungePaymentMatches({ amount: { value: "1.00", currency: "EUR" } }, "guaranteed")).toBe(false);
  });
});
