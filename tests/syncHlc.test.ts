import { describe, expect, it } from "vitest";
import { compareHlc, isHlc, packHlc, receiveHlc, tickHlc, unpackHlc } from "../src/sync/hlc";

describe("the clock the devices share", () => {
  it("packs so that text order is time order", () => {
    const list = [{ ts: 5, n: 0, dev: "b" }, { ts: 5, n: 1, dev: "a" }, { ts: 40, n: 0, dev: "a" }, { ts: 1_790_000_000_000, n: 255, dev: "a" }, { ts: 1_790_000_000_000, n: 256, dev: "a" }];
    const packed = list.map(packHlc);
    expect([...packed].reverse().sort(compareHlc)).toEqual(packed);
    expect(packed.map(unpackHlc)).toEqual(list);
    expect(isHlc(packed[0])).toBe(true); expect(isHlc("5-0-a")).toBe(false); expect(() => unpackHlc("x")).toThrow("BAD_HLC");
  });
  it("a change made after seeing another is later, also on a computer whose clock is behind", () => {
    const home = tickHlc(null, 1_000_000, "home"); // ten minutes ahead of the office
    const office = receiveHlc(null, home, 400_000, "office"), again = tickHlc(office, 400_001, "office");
    expect(compareHlc(office, home)).toBe(1); expect(compareHlc(again, office)).toBe(1);
    expect(compareHlc(receiveHlc(again, home, 400_002, "office"), again)).toBe(1);
  });
  it("never goes back when the clock does, and carries a full counter over", () => {
    let h = tickHlc(null, 500, "a");
    for (const now of [499, 300, 500, 1]) { const n = tickHlc(h, now, "a"); expect(compareHlc(n, h)).toBe(1); h = n; }
    expect(unpackHlc(tickHlc(packHlc({ ts: 9, n: 0xffff, dev: "a" }), 0, "a"))).toEqual({ ts: 10, n: 0, dev: "a" });
  });
  it("two devices at the same moment are ordered the same way everywhere", () => {
    const a = tickHlc(null, 7, "a"), b = tickHlc(null, 7, "b");
    expect(compareHlc(a, b)).toBe(-1); expect(compareHlc(b, a)).toBe(1); expect(compareHlc(a, a)).toBe(0);
  });
});
