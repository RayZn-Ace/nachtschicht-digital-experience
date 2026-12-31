import { describe, expect, it } from "vitest";
import { backoffDelay, withJitter } from "./polling";

describe("polling delays", () => {
  it("adds at most 20% jitter and never shortens the base delay", () => {
    expect(withJitter(15_000, () => 0)).toBe(15_000);
    expect(withJitter(15_000, () => 1)).toBe(18_000);
  });
  it("grows by 1.5x per attempt up to the cap", () => {
    const d = [0, 1, 2, 3, 10].map((n) => backoffDelay(2000, n, 8000, () => 0));
    expect(d).toEqual([2000, 3000, 4500, 6750, 8000]);
  });
  it("payment return polling ends: 10 attempts stay under 80 seconds even with full jitter", () => {
    const total = Array.from({ length: 10 }, (_, n) => backoffDelay(2000, n, 8000, () => 1)).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThan(80_000);
  });
});
