import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTicketAvailability } from "./useTicketAvailability";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {rpc} }));
const snapshot = (event_id: string, remaining: number, expiry: string | null = null) => ({event_id,remaining,types:[],as_of:"2026-11-28T00:00:00Z",next_expiry:expiry});
describe("live availability refresh", () => {
  beforeEach(() => {vi.useFakeTimers(); rpc.mockReset();});
  afterEach(() => vi.useRealTimers());
  it("re-reads at expiry without a new checkout", async () => {
    rpc.mockResolvedValueOnce({data:snapshot("a",0,"2026-11-28T00:00:01Z"),error:null})
      .mockResolvedValue({data:snapshot("a",2),error:null});
    const {result} = renderHook(() => useTicketAvailability("a",true));
    await act(async () => {}); expect(result.current.availability?.remaining).toBe(0);
    await act(async () => {await vi.advanceTimersByTimeAsync(1100);});
    expect(result.current.availability?.remaining).toBe(2); expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("clears old event and ignores its late response", async () => {
    let resolve: (value: unknown) => void = () => {};
    rpc.mockImplementationOnce(() => new Promise((r) => {resolve=r;}))
      .mockResolvedValue({data:snapshot("b",3),error:null});
    const {result,rerender} = renderHook(({id}) => useTicketAvailability(id,true),{initialProps:{id:"a"}});
    rerender({id:"b"}); await act(async () => {});
    await act(async () => {resolve({data:snapshot("a",99),error:null});});
    expect(result.current.availability?.event_id).toBe("b"); expect(result.current.availability?.remaining).toBe(3);
  });
  it("focus error fails closed rather than retaining available places", async () => {
    rpc.mockResolvedValueOnce({data:snapshot("a",9),error:null}).mockResolvedValue({data:null,error:{message:"offline"}});
    const {result} = renderHook(() => useTicketAvailability("a",true));
    await act(async () => {}); expect(result.current.availability?.remaining).toBe(9);
    await act(async () => {window.dispatchEvent(new Event("focus"));});
    expect(result.current.availability).toBeNull(); expect(result.current.failed).toBe(true);
  });
});