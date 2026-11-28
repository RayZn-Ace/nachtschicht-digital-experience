import { describe, expect, it } from "vitest";
import { availabilityRefreshDelay, parseTicketAvailability, ticketRemaining, type TicketAvailability } from "./ticketAvailability";

const data: TicketAvailability = { event_id: "e", remaining: 9, types: [{ id: "t", remaining: 20 }], as_of: "2026-11-28T00:00:00Z", next_expiry: "2026-11-28T00:00:01Z" };
describe("shop uses authoritative event AND category availability", () => {
  it("caps category by the nine remaining event places", () => expect(ticketRemaining(data, "t")).toBe(9));
  it("unknown data and unknown category are non-bookable", () => {
    expect(ticketRemaining(null)).toBe(0); expect(ticketRemaining(data, "internal")).toBe(0);
  });
  it("zero remains sold out while null means unlimited", () => {
    expect(ticketRemaining({ ...data, remaining: 0 })).toBe(0);
    expect(ticketRemaining({ ...data, remaining: null, types: [{id:"t",remaining:null}] }, "t")).toBe(Infinity);
  });
  it("re-reads at hold expiry using server time even with a wrong device clock", () => {
    expect(availabilityRefreshDelay(data)).toBe(1100);
    expect(availabilityRefreshDelay({...data,next_expiry:null})).toBe(15000);
  });
  it("rejects another event and invalid counts", () => {
    expect(() => parseTicketAvailability(data,"other")).toThrow();
    expect(() => parseTicketAvailability({...data,remaining:-1},"e")).toThrow();
    expect(() => parseTicketAvailability({...data,remaining:undefined},"e")).toThrow();
  });
});