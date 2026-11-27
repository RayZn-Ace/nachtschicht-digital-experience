// Pure server-side checkout pricing. Mirrors src/lib/fees.ts + src/lib/discounts.ts
// so the browser total can be verified; the server value is always the one charged.
export interface EventPricing {
  ticket_price: number | null;
  fee_enabled: boolean;
  fee_type: string;
  fee_mode: string;
  fee_amount: number;
  insurance_enabled: boolean;
  insurance_amount: number;
}
export interface TypePricing {
  id: string;
  price: number;
  fee_override_enabled: boolean;
  fee_mode_override: string | null;
  fee_amount_override: number | null;
}
export interface DiscountTerms { discount_type: string; discount_value: number }
export interface PricedLine { ticket_type_id: string | null; quantity: number; unit_price: number; subtotal: number; fee: number; discount: number; total: number }
export interface PricedOrder { lines: PricedLine[]; rawTotal: number; fees: number; discount: number; insurance: number; total: number; count: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;

function lineFee(ev: EventPricing, price: number, qty: number, o?: TypePricing) {
  if (!ev.fee_enabled) return 0;
  let mode = ev.fee_mode, amount = num(ev.fee_amount);
  if (o?.fee_override_enabled && o.fee_mode_override && o.fee_amount_override != null) {
    mode = o.fee_mode_override; amount = num(o.fee_amount_override);
  }
  if (mode === "percent") {
    const per = price * (amount / 100);
    return ev.fee_type === "per_ticket" ? r2(per * qty) : r2(per);
  }
  return ev.fee_type === "per_ticket" ? r2(amount * qty) : r2(amount);
}

export function priceOrder(
  ev: EventPricing,
  items: Array<{ type: TypePricing | null; quantity: number }>,
  discount: DiscountTerms | null,
  insuranceSelected: boolean,
): PricedOrder {
  const base = items.map((i) => ({ i, price: num(i.type ? i.type.price : ev.ticket_price) }));
  const rawTotal = r2(base.reduce((s, b) => s + b.price * b.i.quantity, 0));
  const count = items.reduce((s, i) => s + i.quantity, 0);
  let fees = 0;
  if (ev.fee_enabled && count > 0) {
    if (ev.fee_type === "per_order") {
      fees = ev.fee_mode === "fixed" ? r2(num(ev.fee_amount)) : r2(rawTotal * (num(ev.fee_amount) / 100));
    } else {
      fees = base.reduce((s, b) => s + lineFee(ev, b.price, b.i.quantity, b.i.type ?? undefined), 0);
    }
  }
  let disc = 0;
  if (discount) {
    const v = num(discount.discount_value);
    disc = Math.min(rawTotal, Math.max(0, discount.discount_type === "percent" ? rawTotal * v / 100 : v));
  }
  const insurance = insuranceSelected && ev.insurance_enabled ? r2(num(ev.insurance_amount) * count) : 0;
  const total = r2(Math.max(0, rawTotal - disc + fees + insurance));
  const lines = base.map((b) => {
    const sub = b.price * b.i.quantity;
    const share = rawTotal > 0 ? sub / rawTotal : 1 / Math.max(1, base.length);
    const lf = fees * share, ld = disc * share, li = insurance * (b.i.quantity / Math.max(1, count));
    return { ticket_type_id: b.i.type?.id ?? null, quantity: b.i.quantity, unit_price: b.price, subtotal: r2(sub), fee: r2(lf), discount: r2(ld), total: r2(sub - ld + lf + li) };
  });
  return { lines, rawTotal, fees: r2(fees), discount: r2(disc), insurance, total, count };
}

const ALLOWED_HOSTS = ["nachtschicht-kaiserslautern.app", "www.nachtschicht-kaiserslautern.app", "nachtschicht.smeanet.de", "nachtschicht-kaiserslautern.de", "www.nachtschicht-kaiserslautern.de", "nachtschicht-digital-experience.lovable.app"];
/** Only our own web origins / native scheme may receive the payment return. */
export function safeRedirectUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 500) return null;
  if (/^nachtschicht:\/\/payment-return\/[A-Za-z0-9/_-]*$/.test(raw)) return raw;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && u.hostname === "localhost")) return null;
  const h = u.hostname;
  const ok = ALLOWED_HOSTS.includes(h) || h === "localhost" ||
    ((h.endsWith(".lovable.app") || h.endsWith(".lovableproject.com")) && h.includes("56ca72fb-10ff-4d66-aaa5-9f4252cc9025"));
  return ok ? `${u.origin}${u.pathname}` : null;
}
