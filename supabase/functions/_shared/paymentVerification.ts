// Pure checks for Mollie webhooks: the provider's payment must match the order we created.
export const LOUNGE_DEPOSIT = 50;
export const LOUNGE_FEE_PERCENT = 0.0425;

/** Server-side lounge prepayment; the browser value is never charged. */
export function loungeCharge(bookingType: string): { deposit: number; fee: number; total: number } | null {
  if (bookingType === "non_binding") return { deposit: 0, fee: 0, total: 0 };
  if (bookingType !== "guaranteed") return null;
  const fee = +(LOUNGE_DEPOSIT * LOUNGE_FEE_PERCENT).toFixed(2);
  return { deposit: LOUNGE_DEPOSIT, fee, total: +(LOUNGE_DEPOSIT + fee).toFixed(2) };
}

export interface MolliePaymentLike {
  amount?: { value?: string; currency?: string };
  metadata?: Record<string, unknown> | null;
}

const cents = (v: unknown) => Math.round(Number(v) * 100);

/** Ticket payment: amount/currency must equal the server-set expected_total, or (legacy, no expected_total) cover the stored ticket rows. */
export function ticketPaymentMatches(p: MolliePaymentLike, rows: { total_price: number; fee_amount: number }[], requestedIds: number): boolean {
  if (p.amount?.currency !== "EUR" || !Number.isFinite(cents(p.amount?.value))) return false;
  if (rows.length !== requestedIds || rows.length === 0) return false;
  const paid = cents(p.amount!.value);
  const expected = p.metadata?.expected_total;
  if (expected != null) return paid === cents(expected);
  const stored = rows.reduce((s, r) => s + cents(r.total_price) + cents(r.fee_amount), 0);
  return paid >= stored - 1;
}

export function loungePaymentMatches(p: MolliePaymentLike, bookingType: string): boolean {
  const c = loungeCharge(bookingType);
  if (!c || c.total <= 0) return false;
  return p.amount?.currency === "EUR" && cents(p.amount?.value) === cents(c.total);
}
