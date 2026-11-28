export type TicketAvailability = {
  event_id: string;
  remaining: number | null;
  types: { id: string; remaining: number | null }[];
  as_of: string;
  next_expiry: string | null;
};

export function parseTicketAvailability(value: unknown, eventId: string): TicketAvailability {
  const data = value as TicketAvailability | null;
  const validCount = (n: unknown) => n === null || (typeof n === "number" && Number.isInteger(n) && n >= 0);
  if (!data || data.event_id !== eventId || !validCount(data.remaining)
    || !Array.isArray(data.types) || !data.types.every((t) => typeof t.id === "string" && validCount(t.remaining))
    || !Number.isFinite(Date.parse(data.as_of))
    || (data.next_expiry !== null && !Number.isFinite(Date.parse(data.next_expiry)))) {
    throw new Error("Availability unavailable");
  }
  return data;
}

// Use server time, not the phone's clock. Re-read at expiry even without another purchase.
export function availabilityRefreshDelay(data: TicketAvailability): number {
  if (!data.next_expiry) return 15_000;
  return Math.max(250, Math.min(15_000, Date.parse(data.next_expiry) - Date.parse(data.as_of) + 100));
}

export function ticketRemaining(data: TicketAvailability | null, typeId?: string): number {
  if (!data) return 0; // unknown is never presented as available
  if (!typeId) return data.remaining ?? Infinity;
  const type = data.types.find((t) => t.id === typeId);
  if (!type) return 0;
  return Math.min(data.remaining ?? Infinity, type.remaining ?? Infinity);
}