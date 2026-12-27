/** The tiny net itself. Whether the app may use it is decided in src/algorithms/__benchmarks__/gate.test.ts. */
import { describe, expect, it } from "vitest";
import { ask, inputs, leanOf, plain, unpack, type Model, type Packed } from "../src/algorithms/tinyNet";
import { PACKED } from "../src/algorithms/tinyWeights";
const net = unpack(PACKED);
describe("tiny net", () => {
  it("masks dates, times and numbers, and is not thrown by odd text", () => {
    expect(plain("המבחן נדחה ל-12.1 בשעה 9:30")).toBe(plain("המבחן נדחה ל-3/2 בשעה 14:00"));
    for (const s of ["", "   ", "🙂", "\u0000", "א".repeat(50_000)]) { const a = ask(net, "intent", s)!; expect(a.p).toBeGreaterThan(0); expect(a.p).toBeLessThanOrEqual(1); }
    expect(Math.hypot(...inputs("שלום לכולם", net.d).values())).toBeCloseTo(1, 5);
  });
  it("reads clear sentences right, the same way every time", () => {
    expect(ask(net, "intent", "המבחן נדחה ל-19.1")!.label).toBe("move"); expect(ask(net, "intent", "ציוני תרגיל 2 פורסמו")!.label).toBe("grades");
    expect(ask(net, "recording", "הקלטת הרצאה 4")!.label).toBe("yes"); expect(ask(net, "intent", "ההרצאה מחר מבוטלת")).toEqual(ask(net, "intent", "ההרצאה מחר מבוטלת"));
  });
  it("loses almost nothing by keeping weights as single bytes", () => {
    let seed = 3; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5, d = 512, h = 8, W = Float32Array.from({ length: d * h }, () => rnd() * 3), big = Math.max(...W.map(Math.abs)), ws = big / 127;
    const rest = { d, h, heads: [{ task: "mail" as const, labels: ["a", "b"], sure: 0.5 }], b: Array.from({ length: h }, rnd), v: [Array.from({ length: 2 * h }, rnd)], c: [[0, 0]] };
    const whole = { ...rest, w: W as unknown as Int8Array, ws: 1 } as Model, bytes: Model = { ...rest, w: Int8Array.from(W, (x) => Math.round(x / ws)), ws };
    for (const s of ["שיעור במבני נתונים", "invoice 12", "חדוא תרגיל 3", "sale on books"]) { const a = ask(whole, "mail", s)!, b = ask(bytes, "mail", s)!; expect(Math.abs((a.label === "a" ? a.p : 1 - a.p) - (b.label === "a" ? b.p : 1 - b.p))).toBeLessThan(0.01); }
  });
  it("refuses a broken model instead of guessing", () => { expect(() => unpack({ ...PACKED, w: PACKED.w.slice(0, 400) } as Packed)).toThrow("BAD_MODEL"); expect(ask({ ...net, heads: [] }, "mail", "x")).toBeNull(); });
  it("leans with the student's corrections, a little, up to a limit, and not at all once they are cleared", () => {
    const s = "שינוי בתרגול", before = ask(net, "intent", s)!, many = Array.from({ length: 50 }, () => ({ task: "intent" as const, said: before.label, want: "cancel" })), lean = leanOf(many);
    expect(lean.intent).toEqual({ [before.label]: -1, cancel: 1 }); expect(ask(net, "intent", s, lean)!.p).not.toBe(before.p); expect(leanOf([])).toEqual({}); expect(ask(net, "intent", s, leanOf([]))).toEqual(before);
    expect(leanOf([{ task: "mail", said: "x", want: "x" }])).toEqual({});
  });
  it("answers in well under a millisecond", () => { const t = performance.now(); for (let i = 0; i < 1000; i++) ask(net, "intent", `ההרצאה של יום ${i} נדחתה ליום אחר בגלל מחלה`); expect((performance.now() - t) / 1000).toBeLessThan(1); });
});
