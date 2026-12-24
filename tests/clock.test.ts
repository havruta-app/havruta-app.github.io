import { describe, expect, it } from "vitest";
import { readSkew } from "../src/lib/clock";

describe("the real time on a device whose clock is wrong", () => {
  const real = Date.UTC(2026, 11, 24, 8, 0, 0), header = new Date(real).toUTCString();
  it("is found from the site's answer", () => {
    expect(Math.abs(readSkew(header, real - 180_000, real - 179_800) - 180_000)).toBeLessThan(1500);
    expect(Math.abs(readSkew(header, real + 3_600_000, real + 3_600_100) + 3_600_000)).toBeLessThan(1500);
  });
  it("leaves a good clock, and an answer without a date, alone", () => {
    expect(readSkew(header, real - 200, real + 300)).toBe(0);
    expect(readSkew(null, 0, 1)).toBe(0); expect(readSkew("junk", 0, 1)).toBe(0);
  });
});
