// @vitest-environment happy-dom
/** The writing studio: pens, the live line, held shapes, graphs, ruler, erasers, choosing, levelling and paper. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it } from "vitest";
import { light, onDark } from "../src/pdf-studio/engine/draw";
import { graph, GRAPHS, pieces } from "../src/pdf-studio/engine/graphs";
import { flat, inkPaint, nearLine, outlineOf, piece, thinned, radius, straight, Stroke, type InkLook } from "../src/pdf-studio/engine/ink";
import { expected, LiveInk, LiveLayer, onSpot, passed, spotOf, type Pad } from "../src/pdf-studio/engine/live";
import { blankPage, boxOf, cleanDoc, erase, hits, isDark, lassoed, lookOfPage, restyle, setLook, TINTS, wipe, type Doc, type Ink, type Obj, type Shape, type TextBox } from "../src/pdf-studio/engine/model";
import { bakePdf, readPdf } from "../src/pdf-studio/engine/pdfFile";
import { BarrelSwitch } from "../src/pdf-studio/engine/gestures";
import { along, edgeAt, level, slant, snapDeg } from "../src/pdf-studio/engine/ruler";
import { leftAt, pageLeft } from "../src/pdf-studio/lastPage";
import { startOf, tonesOf } from "../src/components/notes/BookGrid";
import { adjust, paper, shapePaint, snap } from "../src/pdf-studio/engine/shapes";
import { DEFAULTS, hlNow, KEY, load, lookOf, penNow, recall, reload, sameFav, setPrefs, prefs, takeFav } from "../src/pdf-studio/prefs";

const ink = (pts: number[], p: Partial<Ink> = {}): Ink => ({ id: `i${pts[0]}-${pts[1]}`, k: "ink", pen: "ball", pts, c: "#2563eb", w: 2, ...p });
const path = (f: (k: number) => [number, number], n = 60) => Array.from({ length: n + 1 }, (_, i) => [...f(i / n), 0.5]).flat();
const shaky = (p: number[]) => p.map((v, i) => (i % 3 === 2 ? v : v + Math.sin(i * 7.3) * 0.5));
const poly = (...c: [number, number][]) => path((k) => { const s = Math.min(c.length - 2, Math.floor(k * (c.length - 1))), u = k * (c.length - 1) - s; return [c[s][0] + (c[s + 1][0] - c[s][0]) * u, c[s][1] + (c[s + 1][1] - c[s][1]) * u]; }, 100);

/** A canvas that only remembers what it was asked to do. */
function pad() {
  const log: [string, ...number[]][] = [], put = (n: string) => (...a: unknown[]) => { log.push([n, ...(a as number[])]); };
  return { log, count: (n: string) => log.filter((x) => x[0] === n).length, cx: { ...Object.fromEntries(["save", "restore", "setTransform", "clearRect", "beginPath", "moveTo", "lineTo", "bezierCurveTo", "stroke", "fill", "arc"].map((n) => [n, put(n)])), lineWidth: 1, lineCap: "round", lineJoin: "round", strokeStyle: "", fillStyle: "" } as unknown as Pad };
}

describe("the line under the pen", () => {
  const look: InkLook = { pen: "ball", c: "#000000", w: 2 };
  it("draws every piece of the curve once: the settled part is never cleared or drawn again", () => {
    for (const l of [look, { ...look, pen: "fountain" as const }, { ...look, pen: "fountain" as const, calli: true }, { ...look, pen: "pencil" as const }]) {
      const body = pad(), tip = pad(), s = new Stroke(l.calli ? "calli" : l.pen, 0.5), live = new LiveInk(body.cx, tip.cx, s, l); let most = 0, before = 0;
      for (let i = 0; i < 400; i++) { s.add({ x: i * 3, y: Math.sin(i / 9) * 30, t: i * 4 }); live.draw(); most = Math.max(most, body.log.length - before); before = body.log.length; }
      expect(body.count("clearRect")).toBe(0); expect(live.settled).toBe(s.pts.length / 3 - 2);
      expect(most).toBeLessThan(120); // the last point costs as much as the first one
    }
    const body = pad(), s = new Stroke("ball", 0.5), live = new LiveInk(body.cx, pad().cx, s, look); for (let i = 0; i < 50; i++) { s.add({ x: i * 3, y: i % 7, t: i * 4 }); live.draw(); }
    expect(body.count("bezierCurveTo")).toBe(s.pts.length / 3 - 2);
  });
  it("reaches the real tip and the expected points, and clears only the small rectangle they covered", () => {
    const tip = pad(), s = new Stroke("ball", 0.5), live = new LiveInk(pad().cx, tip.cx, s, look);
    for (let i = 0; i < 100; i++) s.add({ x: i * 5, y: 40, t: i * 4 });
    live.draw([{ x: 505, y: 40 }, { x: 515, y: 41 }]); const last = tip.log.filter((x) => x[0] === "bezierCurveTo").pop()!; expect(last.slice(-2)).toEqual([515, 41]);
    const r = live.rect!; expect(r[2]).toBeLessThan(60); expect(r[3]).toBeLessThan(20);
    s.add({ x: 500, y: 40, t: 400 }); live.draw(); expect(tip.log.find((x) => x[0] === "clearRect")).toEqual(["clearRect", ...r]);
  });
  it("takes every point that was gathered into one event, once, and only predictions that are ahead", () => {
    const at = (timeStamp: number) => ({ timeStamp }), e = { ...at(30), getCoalescedEvents: () => [at(10), at(20), at(30)], getPredictedEvents: () => [at(25), at(38), at(46)] };
    expect(passed(e).map((q) => q.timeStamp)).toEqual([10, 20, 30]); expect(passed(e, 20).map((q) => q.timeStamp)).toEqual([30]); expect(passed(e, 30)).toEqual([]);
    expect(expected(e).map((q) => q.timeStamp)).toEqual([38, 46]);
    expect(passed({ timeStamp: 5 })).toHaveLength(1); expect(expected({ timeStamp: 5 })).toEqual([]);
  });
  it("turns the screen into the page with what was measured when the pen came down", () => {
    let asked = 0; const el = { get left() { asked++; return 100; }, top: 50, width: 1190 }, spot = spotOf(el, 595); for (let i = 0; i < 500; i++) onSpot(spot, { clientX: i, clientY: i });
    expect(asked).toBe(1); expect(onSpot(spot, { clientX: 300, clientY: 250 })).toEqual([100, 100]);
  });
});

describe("the canvas of the live line", () => {
  it("is an ordinary clear canvas: one that goes to the screen by itself covered the page in black on real devices", () => {
    const own = HTMLCanvasElement.prototype.getContext, asked: unknown[] = []; HTMLCanvasElement.prototype.getContext = function (_: string, o?: unknown) { asked.push(o); return {} as never; } as never;
    try { new LiveLayer(); } finally { HTMLCanvasElement.prototype.getContext = own; }
    expect(asked).toHaveLength(2); for (const o of asked as { alpha?: boolean; desynchronized?: boolean }[]) { expect(o?.alpha).not.toBe(false); expect(o?.desynchronized).toBeFalsy(); }
  });
});

describe("pens", () => {
  it("a calligraphy nib is thin along its edge and full across it, and a pen that leans does not turn it", () => {
    expect(flat(1, -1)).toBeCloseTo(0.3); expect(flat(1, 1)).toBeCloseTo(1);
    const wide = (dx: number, dy: number, tiltX = 0) => { const s = new Stroke("calli"); for (let i = 0; i < 40; i++) s.add({ x: i * dx, y: 100 + i * dy, t: i * 8, tiltX }); return radius("calli", 6, s.pts[62]); };
    expect(wide(3, 3)).toBeGreaterThan(wide(3, -3) * 1.8); expect(wide(3, 3, 50)).toBe(wide(3, 3));
  });
  it("a shaking hand does not make the calligraphy line jump in width", () => {
    const s = new Stroke("calli", 0.3); for (let i = 0; i < 120; i++) s.add({ x: i * 0.9, y: 50 + (i % 2 ? 0.35 : -0.35), t: i * 5 });
    let most = 0; for (let i = 30; i < s.pts.length; i += 3) most = Math.max(most, Math.abs(radius("calli", 3, s.pts[i + 2] ?? s.pts[i - 1]) - radius("calli", 3, s.pts[i - 1]))); expect(most).toBeLessThan(0.12);
  });
  it("a fountain pen that only touches the glass at the start and the end does not come out as needles, and pressing counts as much as was chosen", () => {
    const run = (feel: number, p: (k: number) => number) => { const s = new Stroke("fountain", 0.5, feel); for (let i = 0; i <= 60; i++) s.add({ x: i * 2, y: 0, t: i * 6, p: p(i / 60) }); return s.pts.filter((_, i) => i % 3 === 2); };
    const w = run(0.7, (k) => Math.sin(k * Math.PI) * 0.7).map((p) => radius("fountain", 2, p)); expect(Math.min(...w)).toBeGreaterThan(Math.max(...w) * 0.5);
    const span = (f: number) => { const l = run(f, (k) => 0.1 + 0.8 * k); return l[l.length - 1] - l[5]; }; expect(span(0)).toBeCloseTo(0, 1); expect(span(1.5)).toBeGreaterThan(span(0.7)); expect(span(0.7)).toBeGreaterThan(0.2);
  });
  it("a held marker becomes straight only when a line was meant", () => {
    expect(nearLine(shaky(path((k) => [k * 200, 40 + Math.sin(k * 9) * 5])), 12)).toBe(true); expect(nearLine(path((k) => [k * 6, 0]), 12)).toBe(false);
    expect(nearLine(path((k) => [100 + 60 * Math.cos(k * 5), 100 + 60 * Math.sin(k * 5)]), 12)).toBe(false);
  });
  it("a ballpoint keeps its width; a pencil is grainy, and wider and paler when it lies down", () => {
    expect(radius("ball", 2, 0.1)).toBe(radius("ball", 2, 1));
    const p = inkPaint(ink([0, 0, 0.5, 50, 0, 0.5], { pen: "pencil" })), low = inkPaint(ink([0, 0, 0.5, 50, 0, 0.5], { pen: "pencil", sh: 1 }));
    expect(p.length).toBeGreaterThan(2); expect(p.some((x) => x.dash)).toBe(true); expect(low[0].alpha!).toBeLessThan(p[0].alpha!);
    const s = new Stroke("pencil"); for (let i = 0; i < 20; i++) s.add({ x: i * 4, y: 0, t: i * 8, tiltX: 60, tiltY: 20 }); expect(s.shade).toBeGreaterThan(0.8);
  });
  it("a marker darkens what is under it, and a straight one keeps to level, upright and 45°", () => {
    expect(inkPaint(ink([0, 0, 0.5, 9, 0, 0.5], { pen: "hl", a: 0.4 }))[0]).toMatchObject({ multiply: true, alpha: 0.4 });
    expect(straight(0, 0, 100, 6)).toEqual([0, 0, 0.5, 100, 0, 0.5]); expect(straight(0, 0, -4, 90)).toEqual([0, 0, 0.5, 0, 90, 0.5]); expect(straight(0, 0, 100, -94)).toEqual([0, 0, 0.5, 97, -97, 0.5]); expect(straight(0, 0, 100, 50)[4]).toBe(50);
  });
  it("ink on dark paper is light, and only on the screen", () => { expect(isDark(TINTS[3])).toBe(true); expect(TINTS.slice(0, 3).some(isDark)).toBe(false); expect(isDark(light("#0f172a"))).toBe(false); const o = ink([0, 0, 0.5, 5, 5, 0.5], { c: "#0f172a" }); expect(onDark(o).c).not.toBe(o.c); expect(o.c).toBe("#0f172a"); });
});

describe("shapes that are held", () => {
  const as = (pts: number[]) => snap(shaky(pts), "#000000", 2);
  it("knows a line, both arrows, a circle, a rectangle, a square, a triangle and a polygon", () => {
    expect(as(path((k) => [10 + k * 200, 50 + k * 30]))?.s).toBe("line");
    expect(as(poly([10, 50], [200, 50], [175, 38], [200, 50], [175, 62]))?.s).toBe("arrow");
    expect(as(poly([35, 38], [10, 50], [35, 62], [10, 50], [200, 50], [175, 38], [200, 50], [175, 62]))?.s).toBe("double");
    const c = as(path((k) => [100 + Math.cos(k * 6.28) * 50, 100 + Math.sin(k * 6.28) * 50]))!; expect(c.s).toBe("ellipse"); expect(Math.abs(c.w - c.h)).toBeLessThan(3);
    expect(as(poly([0, 0], [160, 0], [160, 80], [0, 80], [0, 0]))?.s).toBe("rect");
    const q = as(poly([0, 0], [100, 0], [100, 97], [0, 97], [0, 0]))!; expect(q.s).toBe("rect"); expect(q.w).toBeCloseTo(q.h, 0);
    expect(as(poly([50, 0], [100, 90], [0, 90], [50, 0]))?.s).toBe("tri");
    expect(as(poly(...Array.from({ length: 6 }, (_, i): [number, number] => [100 + Math.cos((i * 2 * Math.PI) / 5) * 80, 100 + Math.sin((i * 2 * Math.PI) / 5) * 80])))?.poly?.length).toBe(10);
  });
  it("leaves writing alone", () => { expect(as(path((k) => [k * 120, 40 + Math.sin(k * 40) * 14]))).toBeNull(); });
  it("goes on with the pen before it is lifted: an end moves, a closed shape grows", () => {
    const l = as(path((k) => [10 + k * 200, 50]))!, moved = adjust(l, [210, 50], [210, 150]); expect(moved.y + moved.h).toBeGreaterThan(140); expect(moved.x).toBeCloseTo(l.x, 0);
    const r: Shape = { id: "r", k: "shape", s: "rect", x: 0, y: 0, w: 100, h: 60, rot: 0, c: "#000000", lw: 1 }, big = adjust(r, [100, 60], [150, 90]); expect(big.w).toBeGreaterThan(120); expect(big.w / big.h).toBeCloseTo(100 / 60, 1);
  });
});

describe("graphs", () => {
  it("every one stays in its box, with whole numbers, and can be found by its lines", () => {
    for (const g of GRAPHS) for (const [w, h] of [[200, 140], [60, 200]]) {
      const d = graph(g, w, h, 7), all = pieces([...d.line, ...d.thin]).flat(); expect(all.length, g).toBeGreaterThan(8); expect(all.every(Number.isFinite), g).toBe(true);
      pieces([...d.line, ...d.thin]).forEach(([ax, ay]) => { expect(ax, g).toBeGreaterThanOrEqual(-5); expect(ax, g).toBeLessThanOrEqual(w + 5); expect(ay, g).toBeGreaterThanOrEqual(-5); expect(ay, g).toBeLessThanOrEqual(h + 5); });
      const o: Shape = { id: "g", k: "shape", s: "axes", g, x: 50, y: 50, w, h, rot: 0, c: "#000000", lw: 1.5 }; expect(shapePaint(o).length, g).toBeGreaterThan(0); const [ax, ay] = pieces(d.line)[0]; expect(hits(o, 50 + ax, 50 + ay, 2), g).toBe(true);
    }
  });
  it("the curves are the right ones", () => {
    const ys = (g: "sin" | "cos" | "bell" | "parab") => pieces(graph(g, 200, 100, 7).line); expect(ys("sin")[0][1]).toBeCloseTo(50); expect(ys("cos")[0][1]).toBeCloseTo(10);
    const top = ys("bell").reduce((a, b) => (b[1] < a[1] ? b : a)); expect(top[0]).toBeCloseTo(100, -1); const low = ys("parab").reduce((a, b) => (b[1] > a[1] ? b : a)); expect(low[0]).toBeCloseTo(100, -1);
  });
  it("dots are not dashes", () => { const s = (p: Partial<Shape>) => shapePaint({ id: "s", k: "shape", s: "rect", x: 0, y: 0, w: 50, h: 50, rot: 0, c: "#000000", lw: 2, ...p })[0].dash; expect(s({})).toBeUndefined(); expect(s({ dash: true })).not.toEqual(s({ dash: true, dot: true })); });
});

describe("ruler", () => {
  it("is pulled to the common angles only when it is near", () => { expect([1.5, 28, 46, 61, 88, 178.5, -43, 200].map((d) => snapDeg(d))).toEqual([0, 30, 45, 60, 90, 0, 135, 20]); expect(snapDeg(37)).toBe(37); });
  it("holds the pen to the edge it came down on, and lets it write elsewhere", () => {
    const r = { x: 100, y: 100, deg: 0, half: 20 }, up = edgeAt(r, 40, 76, 8)!; expect(along(up, 90, 60)).toEqual([90, 80]); expect(along(edgeAt(r, 40, 123, 8)!, 90, 300)).toEqual([90, 120]);
    expect(edgeAt(r, 40, 100, 8)).toBeNull(); expect(edgeAt(r, 40, 20, 8)).toBeNull();
    const e = edgeAt({ ...r, deg: 45 }, 100 + 14.2, 100 - 14.2, 4)!, a = along(e, 150, 40), b = along(e, 20, 10); expect((b[1] - a[1]) / (b[0] - a[0])).toBeCloseTo(1);
  });
});

describe("erasing", () => {
  const word = ink([0, 50, 0.5, 100, 50, 0.5]), mark = ink([0, 52, 0.5, 100, 52, 0.5], { pen: "hl", w: 14, c: "#fde047" }), text: TextBox = { id: "t", k: "text", x: 0, y: 40, w: 100, h: 20, rot: 0, text: "x", fs: 12, c: "#000000" }, all: Obj[] = [mark, word, text];
  it("takes a whole line, or only the part it went over", () => {
    expect(erase(all, 50, 50, 5, { part: false, hlOnly: false })).toEqual([text]);
    const left = erase([word], 50, 50, 8, { part: true, hlOnly: false }) as Ink[]; expect(left).toHaveLength(2); expect(boxOf(left[0])[2]).toBeLessThan(44); expect(boxOf(left[1])[0]).toBeGreaterThan(56);
    expect(erase(all, 50, 300, 5, { part: true, hlOnly: false })).toBe(all);
  });
  it("only the marker goes when that was asked for", () => { expect(erase(all, 50, 50, 5, { part: false, hlOnly: true })).toEqual([word, text]); expect(erase([word], 50, 50, 5, { part: true, hlOnly: true })).toEqual([word]); });
  it("a page is cleared of what was written, and keeps typed text", () => { expect(wipe(all, false)).toEqual([text]); expect(wipe(all, true)).toEqual([word, text]); const l = [text]; expect(wipe(l, false)).toBe(l); });
  it("the pen's button is the eraser, or the lasso, only while it is held", () => {
    let k: "eraser" | "lasso" = "eraser"; const b = new BarrelSwitch<string>(() => k), pen = (buttons: number, button = -1) => ({ pointerType: "pen", button, buttons });
    b.read(pen(33)); expect(b.tool(pen(33), "pen")).toBe("eraser"); b.read(pen(1)); expect(b.tool(pen(1), "pen")).toBe("pen"); k = "lasso"; b.read(pen(1, 5)); expect(b.tool(pen(1, 5), "pen")).toBe("lasso");
  });
});

describe("choosing", () => {
  const long = ink([0, 50, 0.5, 200, 50, 0.5]), near = ink([20, 20, 0.5, 40, 30, 0.5]), loop = [10, 10, 60, 10, 60, 60, 10, 60];
  it("takes what is mostly inside, or everything it touched", () => { expect(lassoed([long, near], loop)).toEqual([near]); expect(lassoed([long, near], loop, true)).toEqual([long, near]); expect(lassoed([ink([300, 300, 0.5, 310, 300, 0.5])], loop, true)).toEqual([]); });
  it("another colour and thickness for all of it", () => { const [a, b, c] = restyle([long, { ...near, pen: "hl" }, { id: "s", k: "shape", s: "rect", x: 0, y: 0, w: 5, h: 5, rot: 0, c: "#000000", lw: 1, fill: "#000000" }], { c: "#dc2626", w: 3 }); expect(a).toMatchObject({ c: "#dc2626", w: 3 }); expect((b as Ink).w).toBeGreaterThan(12); expect(c).toMatchObject({ c: "#dc2626", fill: "#dc2626", lw: 3 }); });
  /** Letters that stand on a line. */
  const line = (deg: number, y0 = 200): Ink[] => { const a = (deg * Math.PI) / 180, r = (x: number, y: number) => [x * Math.cos(a) - y * Math.sin(a) + 60, x * Math.sin(a) + y * Math.cos(a) + y0, 0.5]; return Array.from({ length: 14 }, (_, i) => ink([...r(i * 18, 0), ...r(i * 18 + 1, -11), ...r(i * 18 + 9, -11.5), ...r(i * 18 + 9.5, -1), ...r(i * 18 + 1, 0.5)], { id: `l${i}-${y0}` })); };
  it("levels writing that climbs, down or up, also in two lines", () => {
    for (const d of [-14, -6, 5, 12]) { expect(slant(line(d))).toBeCloseTo(d, -0.3); expect(Math.abs(slant(level(line(d))))).toBeLessThan(0.8); }
    expect(slant([...line(8), ...line(8, 236)])).toBeCloseTo(8, -0.3);
  });
  it("leaves level writing exactly as it is", () => { const l = line(0); expect(level(l)).toBe(l); expect(level([])).toEqual([]); });
});

describe("choices", () => {
  beforeEach(() => { localStorage.clear(); reload(); });
  it("starts with held shapes on, the zoom free and the page scrolling down", () => expect(load()).toMatchObject({ snap: true, lock: false, flow: "v", hlOnly: false, favOpen: true }));
  it("keeps the zoom lock, and choices from before dotted lines existed", () => { setPrefs({ lock: true }); reload(); expect(prefs().lock).toBe(true); localStorage.setItem(KEY, JSON.stringify({ dash: true, shape: "nonsense", pencilA: 9 })); reload(); expect(prefs()).toMatchObject({ line: "dash", shape: "rect", pencilA: 1 }); });
  it("a pinned pen comes back as it was, up to eight of them", () => {
    const f = { pen: "calli" as const, c: "#7c3aed", w: 4 }; setPrefs(takeFav(f)); expect(sameFav(f, penNow(prefs()))).toBe(true); expect(lookOf(f)).toEqual({ pen: "fountain", calli: true, c: "#7c3aed", w: 4 });
    setPrefs(takeFav({ pen: "hl", c: "#86efac", w: 20, a: 0.5 })); expect(hlNow(prefs())).toEqual({ pen: "hl", c: "#86efac", w: 20, a: 0.5 });
    localStorage.setItem(KEY, JSON.stringify({ favs: Array(12).fill(f) })); reload(); expect(prefs().favs).toHaveLength(8); localStorage.setItem(KEY, JSON.stringify({ favs: [{ pen: "x" }] })); reload(); expect(prefs().favs).toEqual(DEFAULTS.favs);
  });
  it("remembers five colours picked by hand", () => { expect(recall([], "#123456", ["#000000"])).toEqual(["#123456"]); expect(recall(["#1", "#2", "#3", "#4", "#5"], "#3", [])).toEqual(["#3", "#1", "#2", "#4", "#5"]); expect(recall(["#1"], "#000000", ["#000000"])).toEqual(["#1"]); });
});

describe("paper and the file", () => {
  it("what writes the file runs in a worker, so it brings no screens and no styles with it", () => {
    const seen = new Set<string>(), walk = (f: string) => { if (seen.has(f)) return; seen.add(f); for (const [, type, from] of readFileSync(f, "utf8").matchAll(/^(?:import|export) (type )?(?:[^"\n]*? from )?"(\.[^"]+)"/gm)) { if (type) continue; const p = join(dirname(f), from), hit = ["", ".ts", ".tsx", "/index.ts"].map((x) => p + x).find((x) => /\.\w+$/.test(x) && existsSync(x)); if (hit) walk(hit); } };
    walk("src/pdf-studio/engine/bake.worker.ts"); expect(seen.size).toBeGreaterThan(5); expect([...seen].filter((f) => !f.endsWith(".ts"))).toEqual([]);
  });
  it("narrow and wide lines, and a colour that can change later", () => {
    const lines = (fine: boolean) => paper({ tpl: "lined", fine }, 595, 842).reduce((n, p) => n + p.d.filter((s) => s[0] === "M").length, 0); expect(lines(true)).toBeGreaterThan(lines(false) * 1.2);
    const d: Doc = { v: 1, pages: [blankPage(595, 842, "grid", { tint: TINTS[1] }), { ...blankPage(), src: 0 }] }, n = setLook(d, d.pages.map((p) => p.id), { tpl: "lined", fine: true, tint: TINTS[3] }); expect(n.pages[0]).toMatchObject({ tpl: "lined", fine: true, tint: TINTS[3] }); expect(n.pages[1]).toBe(d.pages[1]);
  });
  it("any distance between the lines is kept in millimetres, and older files look as they did", () => {
    const rows = (l: Omit<Parameters<typeof paper>[0], "tpl">) => paper({ tpl: "lined", ...l }, 595, 842)[0].d.flatMap((s) => (s[0] === "M" ? [s[2]] : [])), step = (y: number[]) => ((y[1] - y[0]) * 25.4) / 72;
    expect(step(rows({}))).toBeCloseTo(8); expect(step(rows({ fine: true }))).toBeCloseTo(6); expect(step(rows({ gap: 11.5 }))).toBeCloseTo(11.5); expect(step(rows({ gap: 11.5, fine: true }))).toBeCloseTo(11.5);
    const d: Doc = { v: 1, pages: [blankPage(595, 842, "grid", { gap: 12 }), blankPage(595, 842, "blank", { gap: 12 })] }; expect(d.pages[0].gap).toBe(12); expect(d.pages[1]).not.toHaveProperty("gap");
    expect(blankPage(595, 842, d.pages[0].tpl, lookOfPage(d.pages[0]))).toMatchObject({ tpl: "grid", gap: 12 }); // one more page like it
    const m = setLook(d, [d.pages[0].id], { tpl: "grid", gap: 3 }); expect(m.pages[0]).toMatchObject({ gap: 3, fine: true }); expect(cleanDoc(JSON.parse(JSON.stringify(m)))!.pages[0]).toMatchObject({ gap: 3 }); expect(cleanDoc({ v: 1, pages: [{ ...d.pages[0], gap: 0.001 }] })!.pages[0]).not.toHaveProperty("gap");
  });
  it("everything new goes into the PDF and comes back the same, again and again", async () => {
    const wave = path((k) => [100 + k * 200, 100 + Math.sin(k * 9) * 20], 24), sh = (p: Partial<Shape>): Shape => ({ id: "s", k: "shape", s: "axes", x: 100, y: 300, w: 160, h: 120, rot: 0, c: "#0f172a", lw: 1.6, ...p });
    const objs: Obj[] = [ink(wave, { id: "1", pen: "fountain" }), ink(wave, { id: "2", pen: "fountain", calli: true }), ink(wave, { id: "3", pen: "pencil", a: 0.6, sh: 0.5 }), ink(wave, { id: "4", pen: "hl", a: 0.5, w: 14 }), ...GRAPHS.map((g, i) => sh({ id: `g${i}`, g, rot: i * 10 })), sh({ id: "dot", s: "rect", dash: true, dot: true, fill: "#2563eb" }), sh({ id: "poly", s: "rect", poly: [0.5, 0, 1, 0.4, 0.8, 1, 0.2, 1, 0, 0.4] })];
    const doc: Doc = { v: 1, pages: [{ ...blankPage(595, 842, "lined", { fine: true, tint: TINTS[3] }), objs }, blankPage(595, 842, "dots", { tint: TINTS[1], gap: 7.5 })] }; expect(cleanDoc(JSON.parse(JSON.stringify(doc)))).toEqual(JSON.parse(JSON.stringify(doc)));
    let bytes = await bakePdf({ base: null, doc, assets: {}, rasters: {} }); const size = bytes.length;
    for (let i = 0; i < 3; i++) { const r = await readPdf(bytes); expect(JSON.parse(JSON.stringify(r.doc!.pages.map((p) => ({ ...p, src: null }))))).toEqual(JSON.parse(JSON.stringify(doc.pages))); bytes = await bakePdf({ base: r.base, doc: r.doc!, assets: r.assets, rasters: {} }); }
    expect(bytes.length).toBeLessThan(size * 1.3); expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });
});

describe("where a file was left", () => {
  it("is remembered for each file, and the first page is not written at all", () => {
    localStorage.clear(); expect(pageLeft("a")).toBe(0); leftAt("a", 3); leftAt("b", 0); expect(pageLeft("a")).toBe(3); expect(localStorage.getItem("havruta.pdf.at")).toBe('{"a":3}'); leftAt("a", 0); expect(pageLeft("a")).toBe(0); localStorage.setItem("havruta.pdf.at", "[broken"); expect(pageLeft("a")).toBe(0);
  });
});
describe("the start of a note on its sheet", () => {
  it("ends between lines and never inside a block of code or a formula", () => {
    expect(startOf("short")).toBe("short"); expect(startOf("see [[BFS]]")).toBe("see BFS"); expect(startOf("```\na[[1]]\n```")).toContain("a[[1]]"); const code = `${"x".repeat(690)}\n\`\`\`js\n${"a\n".repeat(20)}\`\`\`\nafter`; expect((startOf(code).match(/```/g) ?? []).length).toBe(2); expect(startOf(code)).not.toContain("after"); expect(startOf("y".repeat(9000)).length).toBeLessThanOrEqual(700);
  });
});
describe("the ends of a line", () => {
  // Lands trembling, goes fast, slows down and rests before it lifts, as a hand does.
  const write = (kind: "fountain" | "calli", pen: boolean, dx: number, dy: number) => {
    const s = new Stroke(kind, 0.5); let t = 0, x = 50, y = 50; const add = (p: number, jx = 0, jy = 0) => s.add({ x: x + jx, y: y + jy, t: (t += 8), ...(pen ? { p, tiltX: 35, tiltY: 20 } : {}) });
    for (let i = 0; i < 6; i++) add(0.6, Math.sin(i * 2.3) * 0.7, Math.sin(i * 1.7) * 0.7);
    for (let i = 0; i < 30; i++) { const v = i < 5 ? i * 0.5 : i > 24 ? (30 - i) * 0.5 : 3; x += dx * v; y += dy * v; add(0.35); } for (let i = 0; i < 6; i++) add(0.6, Math.sin(i * 2.9) * 0.6, Math.sin(i * 1.3) * 0.6);
    return { live: s.pts.slice(), pts: s.end(x, y) };
  };
  it("have no ball: nowhere near them is the line wider than a little further in", () => {
    for (const kind of ["fountain", "calli"] as const) for (const pen of [true, false]) for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]]) {
      const w = 3, { live, pts } = write(kind, pen, dx, dy), name = `${kind} ${pen} ${dx},${dy}`, seg = outlineOf({ pen: "fountain", calli: kind === "calli" || undefined, w, pts }), end = 50 + (pts[pts.length - 3] - 50) * dx + (pts[pts.length - 2] - 50) * dy;
      const wide = (a: number, b: number) => { let m = 0; for (const q of seg) { if (q[0] === "Z") continue; const x = Number(q[q.length - 2]) - 50, y = Number(q[q.length - 1]) - 50, at = 50 + x * dx + y * dy; if (at >= a && at <= b) m = Math.max(m, Math.abs(x * dy - y * dx)); } return m; };
      const inside = wide(58, 66), out = wide(end - 16, end - 8); expect(wide(46, 53), `start ${name}`).toBeLessThanOrEqual(inside * 1.05 + 0.25); expect(wide(end - 3, end + 4), `end ${name}`).toBeLessThanOrEqual(out * 1.05 + 0.25);
      expect(radius(kind, w, live[2], 0), `live start ${name}`).toBeLessThanOrEqual(radius(kind, w, live[Math.floor(live.length / 6) * 3 + 2]) * 1.02);
    }
  });
});
describe("lifting the pen", () => {
  it("does not change the line: corners stay sharp and straight parts straight", () => {
    const s = new Stroke("ball", 0.5), legs = [[0, 0], [30, 60], [60, 0], [90, 60]]; let t = 0; for (let k = 0; k < 3; k++) for (let i = 0; i < 40; i++) s.add({ x: legs[k][0] + ((legs[k + 1][0] - legs[k][0]) * i) / 40, y: legs[k][1] + ((legs[k + 1][1] - legs[k][1]) * i) / 40, t: (t += 4) });
    const raw = s.pts.slice(), kept = thinned(raw); expect(kept.length).toBeLessThan(raw.length / 2);
    const walk = (p: number[]) => { const out: number[][] = []; for (let i = 0; i < p.length / 3 - 1; i++) { const c = piece(p, i); for (let j = 0; j <= 20; j++) { const q = j / 20, u = 1 - q; out.push([u ** 3 * p[i * 3] + 3 * u * u * q * c[1] + 3 * u * q * q * c[3] + q ** 3 * c[5], u ** 3 * p[i * 3 + 1] + 3 * u * u * q * c[2] + 3 * u * q * q * c[4] + q ** 3 * c[6]]); } } return out; };
    const a = walk(raw), b = walk(kept); for (const [x, y] of b) expect(Math.min(...a.map((q) => Math.hypot(q[0] - x, q[1] - y)))).toBeLessThan(0.3);
  });
});
describe("the colours of folders", () => { it("are different beside each other", () => { for (const l of [["הרצאות", "מבחני עבר", "תרגולים", "תרגילי בית"], ["Lectures", "Exams", "Homework", "Labs", "Summary sheets"]]) expect(new Set(tonesOf(l).values()).size).toBe(l.length); expect(tonesOf(Array.from({ length: 30 }, (_, i) => `f${i}`)).size).toBe(30); }); });
