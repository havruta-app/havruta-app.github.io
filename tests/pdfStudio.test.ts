import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { boxOf, cleanDoc, cloneObjs, commit, copyPage, blankPage, HISTORY, hits, insertPage, lassoed, movePage, redo, removePage, rotatePage, rubInk, setObjs, toggleMark, transform, undo, unionBox, type Doc, type History, type Ink, type Obj, type Shape, type TextBox } from "../src/pdf-studio/engine/model";
import { curve, inkPaint, nib, outlineOf, radius, Stroke, straight, thinned } from "../src/pdf-studio/engine/ink";
import { dragShape, snap } from "../src/pdf-studio/engine/shapes";
import { wrap } from "../src/pdf-studio/engine/draw";
import { bakePdf, readPdf, STATE } from "../src/pdf-studio/engine/pdfFile";

const ink = (pts: number[], p: Partial<Ink> = {}): Ink => ({ id: "i" + pts[0], k: "ink", pen: "ball", pts, c: "#2563eb", w: 2, ...p });
const box = (p: Partial<Shape> = {}): Shape => ({ id: "s", k: "shape", s: "rect", x: 10, y: 20, w: 40, h: 20, rot: 0, c: "#dc2626", lw: 2, ...p });
const text = (t: string): TextBox => ({ id: "t", k: "text", x: 50, y: 60, w: 200, h: 30, rot: 0, text: t, fs: 14, c: "#0f172a" });
const along = (f: (k: number) => [number, number], n = 60) => Array.from({ length: n + 1 }, (_, i) => [...f(i / n), 0.5]).flat();
const shaky = (p: number[]) => p.map((v, i) => (i % 3 === 2 ? v : v + Math.sin(i * 7.3) * 0.5));

describe("ink", () => {
  it("smooths: a curve passes through every point and never turns into straight pieces", () => {
    const c = curve([0, 0, 0.5, 10, 10, 0.5, 20, 0, 0.5]);
    expect(c.map((s) => s[0])).toEqual(["M", "C", "C"]);
    expect(c[1].slice(-2)).toEqual([10, 10]);
    // The way in and the way out of the middle point are one line: no corner there.
    const [, , , ax, ay] = c[1] as number[], [, bx, by] = c[2] as number[];
    expect((10 - ax) * (by - 10)).toBeCloseTo((10 - ay) * (bx - 10), 5);
  });
  it("a real pressure makes the line wider, and speed makes it thinner when there is none", () => {
    expect(radius("fountain", 4, 0.9)).toBeGreaterThan(radius("fountain", 4, 0.2) * 1.8);
    expect(radius("ball", 4, 0.9)).toBe(radius("ball", 4, 0.1));
    const run = (gap: number) => { const s = new Stroke("fountain"); for (let i = 0; i < 40; i++) s.add({ x: i * gap, y: 0, t: i * 8 }); return s.pts[s.pts.length - 1]; };
    expect(run(1)).toBeGreaterThan(run(14));
    const hard = new Stroke("fountain"); for (let i = 0; i < 40; i++) hard.add({ x: i * 3, y: 0, t: i * 8, p: 0.95 });
    expect(hard.pts[hard.pts.length - 1]).toBeGreaterThan(0.85);
  });
  it("a fountain pen narrows at both ends", () => {
    expect(radius("fountain", 4, 0.5, 0, 100)).toBeLessThan(radius("fountain", 4, 0.5, 50, 50) * 0.85);
    expect(radius("fountain", 4, 0.5, 100, 1)).toBeLessThan(radius("fountain", 4, 0.5, 50, 50));
  });
  it("a leaning nib is thin along the way it leans and full across it", () => { expect(nib(1, 0, 50, 0)).toBeLessThan(0.5); expect(nib(0, 1, 50, 0)).toBeCloseTo(1); expect(nib(1, 0)).toBe(1); });
  it("the shape of a line covers its whole width, also at a sharp corner, and has no broken numbers", () => {
    const o = outlineOf({ pen: "fountain", w: 6, pts: [0, 0, 0.8, 60, 0, 0.8, 0, 4, 0.8] });
    expect(o.flat().every((v) => typeof v === "string" || Number.isFinite(v))).toBe(true);
    const ys = o.flatMap((s) => (s.length > 1 ? [s[s.length - 1] as number] : [])); expect(Math.min(...ys)).toBeLessThan(-2);
    expect(outlineOf({ pen: "fountain", w: 4, pts: [5, 5, 0.5] }).length).toBeGreaterThan(3); // a dot
  });
  it("drops points that say nothing", () => { expect(thinned(along((k) => [k * 100, 0]))).toHaveLength(6); expect(thinned(along((k) => [k * 100, Math.sin(k * 6) * 20])).length).toBeGreaterThan(18); });
  it("a marker darkens the page instead of covering it, and snaps level", () => { expect(inkPaint(ink([0, 0, 1, 9, 9, 1], { pen: "hl" }))[0]).toMatchObject({ multiply: true }); expect(straight(0, 10, 100, 14)).toEqual([0, 10, 0.5, 100, 10, 0.5]); });
});

describe("tidy shapes", () => {
  const c = "#000000";
  it("line, level when it nearly is", () => expect(snap(shaky(along((k) => [k * 100, k * 3])), c, 1)).toMatchObject({ s: "line", h: 0 }));
  it("arrow in one stroke", () => {
    const a = [...along((k) => [k * 100, 20]), ...along((k) => [100 - k * 14, 20 - k * 9], 12), ...along((k) => [86 + k * 14, 11 + k * 9], 12), ...along((k) => [100 - k * 14, 20 + k * 9], 12)];
    expect(snap(a, c, 1)).toMatchObject({ s: "arrow", x: 0, y: 20 });
    expect(snap(a, c, 1)!.w).toBeCloseTo(100, 0);
  });
  const walk = (p: [number, number][]) => along((k) => { const t = Math.min(k * (p.length - 1), p.length - 1.0001), i = Math.floor(t), f = t - i; return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f]; }, 100);
  it("rectangle, circle and triangle", () => {
    expect(snap(shaky(walk([[0, 0], [90, 0], [90, 40], [0, 40], [0, 0]])), c, 1)).toMatchObject({ s: "rect" });
    const e = snap(shaky(along((k) => [50 + Math.cos(k * 6.28) * 30, 50 + Math.sin(k * 6.28) * 31])), c, 1)!; expect(e.s).toBe("ellipse"); expect(e.w).toBe(e.h);
    const t = snap(walk([[50, 0], [100, 80], [0, 80], [50, 0]]), c, 1)!; expect(t.s).toBe("tri"); expect(t.p).toHaveLength(6);
  });
  it("handwriting stays handwriting", () => expect(snap(along((k) => [k * 60 + Math.sin(k * 25) * 8, Math.cos(k * 25) * 12]), c, 1)).toBeNull());
  it("Shift holds a square and 45°", () => { expect(dragShape("rect", 10, 10, 40, 20, true)).toEqual({ x: 10, y: 10, w: 30, h: 30 }); expect(dragShape("line", 0, 0, 50, 45, true).w).toBeCloseTo(dragShape("line", 0, 0, 50, 45, true).h); });
});

describe("choosing and moving", () => {
  const list: Obj[] = [ink([20, 20, 0.5, 40, 40, 0.5]), box(), box({ id: "far", x: 300, y: 300 }), text("שלום")];
  it("the lasso takes what is inside it", () => {
    expect(lassoed(list, [0, 0, 80, 0, 80, 50, 0, 50]).map((o) => o.id)).toEqual(["i20", "s"]);
    expect(lassoed(list, [0, 0, 1, 1])).toEqual([]);
  });
  it("a touch hits lines on their line and boxes with a filling anywhere", () => {
    expect(hits(list[0], 30, 30, 1)).toBe(true); expect(hits(list[0], 40, 20, 1)).toBe(false);
    expect(hits(box(), 30, 30, 1)).toBe(false); expect(hits(box({ fill: "#fde047" }), 30, 30, 1)).toBe(true); expect(hits(box({ rot: 90 }), 40, 30, 1)).toBe(true);
  });
  it("moves, grows and turns, and turning back returns the same place", () => {
    expect(transform(box(), { dx: 5, dy: -5 })).toMatchObject({ x: 15, y: 15, w: 40 });
    expect(transform(box(), { s: 2, cx: 10, cy: 20 })).toMatchObject({ x: 10, y: 20, w: 80, h: 40, lw: 4 });
    const t = transform(text("a"), { s: 2, cx: 50, cy: 60 }); expect(t.fs).toBe(28);
    const there = list.map((o) => transform(o, { deg: 37, cx: 100, cy: 100 })), back = there.map((o) => transform(o, { deg: -37, cx: 100, cy: 100 }));
    back.forEach((o, i) => boxOf(o).forEach((v, k) => expect(v).toBeCloseTo(boxOf(list[i])[k], 0)));
    expect(unionBox(list)![2]).toBe(341);
  });
  it("copies stand on their own", () => { const [a] = cloneObjs([box()]); expect(a.id).not.toBe("s"); expect(a).toMatchObject({ x: 22, y: 32 }); });
  it("the precise eraser cuts a line in two and leaves the rest", () => {
    const parts = rubInk(ink([0, 0, 0.5, 100, 0, 0.5]), 50, 0, 5);
    expect(parts).toHaveLength(2); expect(boxOf(parts[0])[2]).toBeLessThan(47); expect(boxOf(parts[1])[0]).toBeGreaterThan(53);
    const o = ink([0, 0, 0.5, 100, 0, 0.5]); expect(rubInk(o, 50, 40, 5)[0]).toBe(o);
  });
});

const page = (id: string, src: number | null, objs: Obj[] = []) => ({ id, src, w: 595, h: 842, rot: 0, objs, ...(src === null ? { tpl: "grid" as const } : {}) });
const doc3 = (): Doc => ({ v: 1, pages: [page("a", 0), page("b", 1), page("c", 2)] });
describe("pages and history", () => {
  const ids = (d: Doc) => d.pages.map((p) => p.id).join("");
  it("insert, move, copy, remove, bookmark", () => {
    const d = insertPage(doc3(), 1, { ...blankPage(500, 700, "cornell"), id: "n" }); expect(ids(d)).toBe("anbc"); expect(d.pages[1]).toMatchObject({ src: null, tpl: "cornell", w: 500 });
    expect(ids(movePage(d, "a", 3))).toBe("nbca"); expect(ids(removePage(d, "n"))).toBe("abc");
    const c = copyPage(setObjs(doc3(), "a", () => [box()]), "a"); expect(c.pages[1]).toMatchObject({ src: 0 }); expect(c.pages[1].objs[0].id).not.toBe("s");
    expect(toggleMark(toggleMark(d, "a"), "a").pages[0].mark).toBeUndefined();
    const one: Doc = { v: 1, pages: [page("a", 0)] }; expect(removePage(one, "a")).toBe(one); // a file always has a page
  });
  it("four turns bring everything back", () => {
    let d = setObjs(doc3(), "a", () => [ink([10, 20, 0.5, 30, 40, 0.5]), box()]); const was = d.pages[0];
    d = rotatePage(d, "a"); expect(d.pages[0]).toMatchObject({ w: 842, h: 595, rot: 90 }); expect((d.pages[0].objs[0] as Ink).pts.slice(0, 2)).toEqual([822, 10]);
    for (let i = 0; i < 3; i++) d = rotatePage(d, "a");
    expect(d.pages[0]).toMatchObject({ w: 595, h: 842, rot: 0 }); expect((d.pages[0].objs[0] as Ink).pts).toEqual((was.objs[0] as Ink).pts); expect(d.pages[0].objs[1]).toMatchObject({ x: 10, y: 20, rot: 0 });
  });
  it("undo and redo over more than 50 steps, pages included", () => {
    let h: History = { doc: doc3(), undo: [], redo: [] };
    for (let i = 0; i < 80; i++) h = commit(h, setObjs(h.doc, "a", (l) => [...l, box({ id: `s${i}` })]));
    h = commit(h, removePage(h.doc, "b")); h = undo(h); expect(ids(h.doc)).toBe("abc");
    for (let i = 0; i < 80; i++) h = undo(h); expect(h.doc.pages[0].objs).toHaveLength(0); expect(undo(h)).toBe(h);
    for (let i = 0; i < 81; i++) h = redo(h); expect(ids(h.doc)).toBe("ac"); expect(h.doc.pages[0].objs).toHaveLength(80); expect(HISTORY).toBeGreaterThanOrEqual(50);
    expect(commit(undo(h), doc3()).redo).toEqual([]);
  });
  it("a strange list of marks is refused or cleaned", () => {
    expect(cleanDoc({ v: 2 })).toBeNull(); expect(cleanDoc({ v: 1, pages: [{ w: "x" }] })).toBeNull();
    expect(cleanDoc({ v: 1, pages: [page("a", 0, [box(), { ...box(), c: "url(x)" }, { k: "ink" } as never, ink([1, 2, NaN])])] })!.pages[0].objs).toHaveLength(1);
  });
});

describe("the PDF itself", () => {
  const source = async (n = 3, turnFirst = 0) => { const p = await PDFDocument.create(), f = await p.embedFont(StandardFonts.Helvetica); for (let i = 0; i < n; i++) { const g = p.addPage([595, 842]); g.drawText(`Page ${i + 1}`, { x: 50, y: 700, font: f }); if (!i && turnFirst) g.setRotation(degrees(turnFirst)); } return p.save(); };
  const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const JPG = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="), (c) => c.charCodeAt(0));
  const he = "הסתברות מותנית P(A|B) = 0.5 ועוד";
  const full = (): Doc => ({ v: 1, pages: [page("a", 0, [ink([10, 10, 0.4, 50, 60, 0.9, 90, 20, 0.2], { pen: "fountain" }), ink([10, 90, 0.5, 200, 90, 0.5], { pen: "hl", w: 12 }), box({ white: true, c: "#ffffff" }), box({ id: "f", s: "ellipse", fill: "#fde047", dash: true }), text(he)]),
    { ...page("n", null, [{ id: "m", k: "math", x: 40, y: 40, w: 80, h: 30, rot: 0, tex: "\\frac{1}{2}", c: "#0f172a" }, { id: "p", k: "img", x: 40, y: 100, w: 50, h: 50, rot: 30, a: "pic1", crop: [0, 0, 0.5, 1] }]) }, page("b", 1)] });
  const bake = async (doc: Doc, base: Uint8Array | null) => bakePdf({ base, doc, assets: { pic1: JPG }, rasters: { t: PNG, m: PNG } });

  it("is a real PDF, and opens again with every mark still editable", async () => {
    const base = await source(), out = await bake(full(), base);
    expect(new TextDecoder().decode(out.slice(0, 5))).toBe("%PDF-");
    const pdf = await PDFDocument.load(out); expect(pdf.getPageCount()).toBe(3); expect(pdf.getPage(1).getSize()).toEqual({ width: 595, height: 842 });
    const r = await readPdf(out);
    expect(r.doc!.pages.map((p) => [p.src, p.tpl])).toEqual([[0, undefined], [null, "grid"], [2, undefined]]);
    expect(r.doc!.pages[0].objs).toEqual(full().pages[0].objs); expect(r.doc!.pages[1].objs).toEqual(full().pages[1].objs);
    expect((r.doc!.pages[0].objs[4] as TextBox).text).toBe(he); // the words themselves, in the order they were typed
    expect(r.assets.pic1).toEqual(JPG);
  });
  it("saving again and again never draws twice and does not grow", async () => {
    let bytes = await bake(full(), await source()); const first = bytes.length;
    for (let i = 0; i < 4; i++) { const r = await readPdf(bytes); bytes = await bake(r.doc!, r.base); }
    expect(Math.abs(bytes.length - first)).toBeLessThan(400);
    expect((await readPdf(bytes)).doc!.pages[0].objs).toHaveLength(5);
    const clean = await PDFDocument.load((await readPdf(bytes)).base); expect(clean.catalog.toString()).not.toContain(STATE);
    const layers = (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().filter(([, o]) => String((o as { dict?: unknown }).dict ?? "").includes("/HavrutaLayer") && String((o as { dict?: unknown }).dict).includes("/Form"));
    expect(layers).toHaveLength(2); // one drawing on each page that has marks
  });
  it("turned, moved, copied and removed pages arrive as they were left", async () => {
    let d: Doc = { v: 1, pages: [page("a", 0), page("b", 1, [box()]), page("c", 2)] };
    d = rotatePage(d, "b"); d = copyPage(d, "b"); d = removePage(d, "a"); d = movePage(d, "c", 0);
    const out = await PDFDocument.load(await bake(d, await source())); expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([0, 90, 90]);
    const r = await readPdf(await out.save()); expect(r.doc!.pages.map((p) => [p.src, p.rot, p.w])).toEqual([[0, 0, 595], [1, 0, 842], [2, 0, 842]]);
  });
  it("a page that was already turned keeps its marks upright", async () => {
    const d: Doc = { v: 1, pages: [{ ...page("a", 0, [box()]), w: 842, h: 595 }] };
    const r = await readPdf(await bake(d, await source(1, 90))); expect(r.doc!.pages[0].objs).toEqual([box()]);
  });
  it("a new notebook has no file under it", async () => { const r = await readPdf(await bake({ v: 1, pages: [blankPage(595, 842, "lined"), blankPage(595, 842, "dots")] }, null)); expect(r.doc!.pages.map((p) => p.tpl)).toEqual(["lined", "dots"]); });
  it("a file whose pages were changed by another program is taken as it looks", async () => {
    const p = await PDFDocument.load(await bake(full(), await source())); p.removePage(2); const b = await p.save(); expect((await readPdf(b)).doc).toBeNull();
    const plain = await source(); expect((await readPdf(plain)).base).toBe(plain);
  });
});

describe("text", () => {
  const w = (s: string) => s.length * 10;
  it("breaks lines between words, keeps typed breaks and the order of the letters", () => { expect(wrap("אחת שתיים שלוש", 100, w)).toEqual(["אחת שתיים", "שלוש"]); expect(wrap("a\n\nb", 100, w)).toEqual(["a", "", "b"]); expect(wrap("אבגדהוזחטיכלמנ", 50, w).join("")).toBe("אבגדהוזחטיכלמנ"); });
});

describe("icons of the studio", () => {
  it("every icon named on its screens exists", async () => {
    const fs = await import("node:fs"), known = new Set<string>();
    for (const f of ["src/components/ui/AppIcons.tsx", "src/components/ui/moreIcons.ts", "src/pdf-studio/icons.tsx"]) for (const m of fs.readFileSync(f, "utf8").matchAll(/^ {2}(\w+): "M/gm)) known.add(m[1]);
    const missing: string[] = [];
    for (const f of fs.readdirSync("src/pdf-studio").filter((x) => x.endsWith(".tsx"))) for (const m of fs.readFileSync(`src/pdf-studio/${f}`, "utf8").matchAll(/<Ic n=(?:"(\w+)"|\{[^}]*?\? "(\w+)" : "(\w+)")/g)) for (const n of m.slice(1)) if (n && !known.has(n)) missing.push(`${f}: ${n}`);
    expect(missing).toEqual([]);
  });
});

describe("going to the page it was left on", () => {
  it("waits until the window was measured and the page was fitted to it, and then goes there once", async () => {
    const { Jump } = await import("../src/pdf-studio/jump"), j = new Jump();
    expect(j.ask(2, 0, { h: 0, pages: 6, zoom: 1, fits: null })).toBeNull(); // the file has just been brought, and nothing is laid out
    expect(j.due({ h: 0, pages: 6, zoom: 1, fits: null })).toBeNull();
    expect(j.due({ h: 800, pages: 6, zoom: 1, fits: 0.7 })).toBeNull(); // another layout is coming, which would move it
    expect(j.due({ h: 800, pages: 6, zoom: 0.7, fits: 0.7 })).toEqual({ i: 2, y: 0 }); expect(j.due({ h: 800, pages: 6, zoom: 0.7, fits: 0.7 })).toBeNull();
    expect(j.ask(4, 0, { h: 800, pages: 6, zoom: 1.3, fits: null })).toEqual({ i: 4, y: 0 }); // laid out: at once
  });
});
