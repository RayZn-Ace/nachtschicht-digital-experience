import { describe, it, expect } from "vitest";
import { isHoldConflict, displayStatus } from "./holdConflicts";

describe("hold conflicts", () => {
  it("pending with conflict mark is a reconciliation case, not normal pending", () => {
    expect(isHoldConflict({ status: "pending", hold_conflict_at: "2026-11-28T00:00:00Z" })).toBe(true);
    expect(displayStatus({ status: "pending", hold_conflict_at: "2026-11-28T00:00:00Z" })).toBe("abgleich");
  });
  it("normal pending stays pending", () => {
    expect(isHoldConflict({ status: "pending", hold_conflict_at: null })).toBe(false);
    expect(displayStatus({ status: "pending" })).toBe("pending");
  });
  it("confirmed or cancelled tickets are no longer open cases", () => {
    expect(isHoldConflict({ status: "confirmed", hold_conflict_at: "2026-11-28T00:00:00Z" })).toBe(false);
    expect(isHoldConflict({ status: "cancelled", hold_conflict_at: "2026-11-28T00:00:00Z" })).toBe(false);
  });
});
