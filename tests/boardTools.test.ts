import { describe, expect, it } from "vitest";
import { followers, holdAt, lineUp, PAGE_W, pageCount, pageOf, pulled, recognise, template, TEMPLATES } from "../src/social/boardTools";
import { cleanEl, emptyCanvas, topAt, upsert, type El } from "../src/social/canvas";
import { mathBox, mathSize, mathSvg } from "../src/social/mathBox";

const by = { id: "a", name: "Dana", color: "#0d9488" };
const el = (id: string, over: Partial<El> = {}): El => ({ id, kind: "rect", x: 0, y: 0, w: 100, h: 50, c: 0, sw: 2, z: 1, by, at: 10, up: 10, ...over });
const wobble = (n: number, f: (t: number) => [number, number], by = 3) => Array.from({ length: n }, (_, i) => { const [x, y] = f(i / (n - 1)); return [x + Math.sin(i * 1.7) * by, y + Math.cos(i * 2.3) * by]; }).flat();
const poly = (c: [number, number][]) => (t: number): [number, number] => { const k = Math.min(c.length - 1e-6, t * c.length), i = Math.floor(k), a = c[i], b = c[(i + 1) % c.length], u = k - i; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };

describe("tidying a drawn shape", () => {
  it("knows a wobbly circle, rectangle, diamond, triangle and line", () => {
    const c = recognise(wobble(60, (t) => [200 + 80 * Math.cos(t * 6.2), 200 + 74 * Math.sin(t * 6.2)]));
    expect(c).toMatchObject({ kind: "ellipse" });
    expect((c as { w: number }).w).toBe((c as { h: number }).h); // almost a circle: a real one
    expect(recognise(wobble(80, poly([[0, 0], [240, 4], [236, 120], [2, 116]])))).toMatchObject({ kind: "rect" });
    expect(recognise(wobble(80, poly([[100, 0], [200, 100], [100, 200], [0, 100]])))).toMatchObject({ kind: "diamond" });
    expect(recognise(wobble(80, poly([[100, 0], [220, 180], [0, 176]])))).toMatchObject({ kind: "triangle" });
    expect(recognise(wobble(30, (t) => [t * 300, 5 + t * 6], 1))).toMatchObject({ kind: "line", h: 0 });
  });
  it("leaves writing and scribbles alone", () => {
    expect(recognise([0, 0, 1, 1])).toBeNull();
    expect(recognise(wobble(80, (t) => [t * 200, 40 * Math.sin(t * 20)]))).toBeNull();
    expect(recognise(wobble(200, (t) => [60 * Math.cos(t * 30) * (1 - t * 0.7), 60 * Math.sin(t * 30) * (1 - t * 0.7)]))).toBeNull();
  });
});

describe("arrows that hold on", () => {
  const a = el("a"), b = el("b", { x: 300 });
  it("finds the nearest side, and follows when the item moves", () => {
    expect(holdAt([a, b], 304, 24, 10)).toEqual(["b", 0, 0.5]);
    expect(holdAt([a, b], 200, 24, 10)).toBeNull();
    const line = el("l", { kind: "arrow", x: 100, y: 25, w: 200, h: 0, from: ["a", 1, 0.5], to: ["b", 0, 0.5] });
    expect(followers([a, b, line], new Map([["b", { ...b, x: 400, y: 100 }]]))).toEqual([{ ...line, w: 300, h: 100 }]);
    expect(followers([a, b, line], new Map([["z", a]]))).toEqual([]);
    expect(pulled(line, (id) => (id === "a" ? a : undefined))).toBe(line); // the other item is gone: the end stays
  });
  it("accepts what an end holds from others only in the right shape", () => {
    expect(cleanEl(el("l", { kind: "arrow", from: ["a", 7, 0.5] }))?.from).toEqual(["a", 1, 0.5]);
    expect(cleanEl({ ...el("l", { kind: "arrow" }), to: [{}, 0, 0] })?.to).toBeUndefined();
    expect(cleanEl(el("r", { from: ["a", 1, 1] }))?.from).toBeUndefined();
  });
});

it("lines up edges and middles, and only when close", () => {
  const r = lineUp({ x0: 103, y0: 200, x1: 203, y1: 250 }, [{ x0: 100, y0: 0, x1: 260, y1: 50 }], 6);
  expect(r).toMatchObject({ dx: -3, dy: 0 }); expect(r.guides).toEqual([{ v: true, at: 100, a: 0, b: 250 }]);
  expect(lineUp({ x0: 130, y0: 200, x1: 160, y1: 250 }, [{ x0: 0, y0: 0, x1: 50, y1: 50 }], 6).guides).toEqual([]);
});

it("pages are places on the board, so older versions lose nothing", () => {
  expect(pageOf(el("a", { x: -500 }))).toBe(0);
  expect(pageOf(el("a", { x: 2 * PAGE_W + 30 }))).toBe(2);
  expect(pageCount(upsert(emptyCanvas(), el("a", { x: 2 * PAGE_W })))).toBe(3);
  expect(pageCount(emptyCanvas())).toBe(1);
});

it("a locked page is written on, not picked", () => {
  const page = el("p", { kind: "image", lock: true, w: 500, h: 500 });
  expect(topAt([page], 100, 100, 5)).toBeUndefined();
  expect(topAt([{ ...page, lock: undefined }], 100, 100, 5)?.id).toBe("p");
});

it("every template is made of items the board accepts", () => {
  for (const t of TEMPLATES) {
    let n = 0;
    const parts = template(t, PAGE_W, 0, () => `t${n++}`);
    expect(parts.length).toBeGreaterThan(3);
    for (const p of parts) { expect(cleanEl(el(p.id, p))).toMatchObject({ kind: p.kind, x: p.x }); expect(pageOf(p)).toBe(1); }
  }
});

describe("formulas", () => {
  const m = (s: string, fs: number) => [...s].length * fs * 0.5;
  const letters = (src: string) => mathBox(src, m).ops.flatMap((o) => ("s" in o ? [o.s] : [])).join("");
  it("lays out fractions, roots, powers, sums, brackets and tables", () => {
    expect(letters("\\frac{a}{b}+\\sqrt{x^2}")).toBe("ab+x2");
    const f = mathBox("\\frac{a}{b}", m), one = mathBox("a", m);
    expect(f.a + f.d).toBeGreaterThan((one.a + one.d) * 1.5);
    expect(letters("\\sum_{i=1}^{n} i \\le \\infty")).toBe("∑ni=1i≤∞");
    expect(letters("\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}")).toBe("1234");
    expect(letters("$x$")).toBe("x");
    expect(mathSize("x", 40, m).h).toBeCloseTo(mathSize("x", 20, m).h * 2);
  });
  it("never breaks on what others send", () => {
    for (const s of ["", "{", "}", "\\frac", "\\frac{", "x^", "^", "\\left(", "\\begin{pmatrix}", "\\begin{x}&&&", "\\sqrt[", "{".repeat(4000), "\\constructor{a}", "\\__proto__", "\\sqrt".repeat(700), "a^".repeat(1500)]) {
      const b = mathBox(s, m);
      expect(Number.isFinite(b.w) && Number.isFinite(b.a) && Number.isFinite(b.d)).toBe(true);
    }
    expect(mathSvg("\\text{<script>\"}", 0, 0, 20, "#000", m)).not.toContain("<script");
  });
});
