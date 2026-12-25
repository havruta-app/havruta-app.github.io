import { describe, expect, it } from "vitest";
import { fibonacci, neighbours, project } from "../src/landing/orbit";

describe("the 3D core of the landing", () => {
  it("spreads points evenly on a ball, each with a few close neighbours", () => {
    const p = fibonacci(132), n = neighbours(p);
    for (const [x, y, z] of p) expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    const count = p.map((_, i) => n.filter(([a, b]) => a === i || b === i).length);
    expect(Math.min(...count)).toBeGreaterThanOrEqual(2); expect(Math.max(...count)).toBeLessThanOrEqual(8);
  });
  it("draws what is nearer bigger, and a half turn swaps near and far", () => {
    const near = project([0, 0, -1], 0, 0), far = project([0, 0, -1], Math.PI, 0);
    expect(near[2]).toBeGreaterThan(1); expect(far[2]).toBeLessThan(1); expect(near[3]).toBeCloseTo(-far[3]);
  });
});
