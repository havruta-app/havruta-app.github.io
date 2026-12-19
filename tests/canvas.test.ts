import { describe, expect, it } from "vitest";
import {
  authors, bounds, cleanEl, clearCanvas, constrain, emptyCanvas, fitCam, fromStroke, hit, mergeCanvas, remove, resized, snapshotParts,
  strokeFrom, textDir, thinPts, toScreen, toSVG, toWorld, topAt, upsert, wrapText, zoomAt, type El,
} from "../src/social/canvas";

const by = (id = "a", name = "Dana") => ({ id, name, color: "#0d9488" });
const el = (id: string, over: Partial<El> = {}): El => ({ id, kind: "rect", x: 0, y: 0, w: 100, h: 50, c: 0, sw: 2, z: 1, by: by(), at: 10, up: 10, ...over });

describe("infinite board model", () => {
  it("keeps the newest version, whatever order versions arrive in", () => {
    const v1 = el("x", { up: 10 }), v2 = el("x", { up: 20, x: 50, ed: "Noa" });
    const a = upsert(upsert(emptyCanvas(), v1), v2), b = upsert(upsert(emptyCanvas(), v2), v1);
    expect(a.els.x.x).toBe(50);
    expect(b.els.x.x).toBe(50);
    expect(a.els.x.by.name).toBe("Dana"); // the author never changes
    expect(a.els.x.ed).toBe("Noa");
  });

  it("a delete wins over older versions and loses to a newer one (undo of the delete)", () => {
    let cv = upsert(emptyCanvas(), el("x", { up: 10 }));
    cv = remove(cv, "x", 15);
    expect(cv.els.x).toBeUndefined();
    expect(upsert(cv, el("x", { up: 12 })).els.x).toBeUndefined();
    expect(upsert(cv, el("x", { up: 16 })).els.x).toBeDefined();
    // A delete made before an edit it never saw leaves the edit in place.
    const edited = upsert(emptyCanvas(), el("y", { up: 30 }));
    expect(remove(edited, "y", 20).els.y).toBeDefined();
  });

  it("clear removes what was created before it, also when it arrives late", () => {
    let cv = upsert(upsert(emptyCanvas(), el("old", { at: 5, up: 40 })), el("new", { at: 50, up: 50 }));
    cv = clearCanvas(cv, 30);
    expect(Object.keys(cv.els)).toEqual(["new"]);
    expect(upsert(cv, el("late", { at: 20, up: 20 })).els.late).toBeUndefined();
    expect(clearCanvas(cv, 10)).toBe(cv);
  });

  it("merges snapshots in parts and reaches the same board", () => {
    let src = emptyCanvas();
    for (let i = 0; i < 30; i++) src = upsert(src, el(`e${i}`, { x: i * 10, text: "x".repeat(200), kind: "text", fs: 20 }));
    src = remove(src, "gone", 99);
    const parts = snapshotParts(src, 2000);
    expect(parts.length).toBeGreaterThan(1);
    const dst = parts.reduce((cv, p) => mergeCanvas(cv, p), emptyCanvas());
    expect(Object.keys(dst.els).sort()).toEqual(Object.keys(src.els).sort());
    expect(dst.dead.gone).toBe(99);
  });

  it("rejects malformed elements from the network", () => {
    expect(cleanEl(null)).toBeNull();
    expect(cleanEl({ ...el("x"), kind: "script" })).toBeNull();
    expect(cleanEl({ ...el("x"), up: 1, at: 10 })).toBeNull();
    expect(cleanEl({ ...el("s"), kind: "stroke", pts: [1, 2, 3] })).toBeNull();
    expect(cleanEl({ ...el("i"), kind: "image", src: "javascript:alert(1)" })).toBeNull();
    expect(cleanEl({ ...el("i"), kind: "image", src: "data:image/svg+xml;base64,PHN2Zz4=" })).toBeNull();
    expect(cleanEl({ ...el("i"), kind: "image", src: "data:image/png;base64,iVBORw0KGgo=" })?.src).toContain("png");
    const t = cleanEl({ ...el("t"), kind: "text", text: "y".repeat(10_000), fs: 900, by: { id: "a", name: "n".repeat(99), color: "red;" } })!;
    expect(t.text).toHaveLength(4000);
    expect(t.fs).toBe(200);
    expect(t.by.name).toHaveLength(40);
    expect(t.by.color).toBe("#64748b");
  });

  it("turns an old fixed-board stroke into an element at the same place", () => {
    const e = fromStroke({ id: "s", ts: 5, c: 2, w: 3, pts: [100, 200, 150, 260] });
    expect([e.x, e.y, e.w, e.h]).toEqual([100, 200, 50, 60]);
    expect(e.pts).toEqual([0, 0, 50, 60]);
    expect(fromStroke({ id: "e", ts: 5, c: 5, w: 3, pts: [1, 1] }).c).toBe(-1); // old eraser
  });

  it("hits shapes on their outline and filled ones inside", () => {
    const r = el("r");
    expect(hit(r, 0, 25, 2)).toBe(true);
    expect(hit(r, 50, 25, 2)).toBe(false);
    expect(hit({ ...r, fill: true }, 50, 25, 2)).toBe(true);
    const s = strokeFrom([0, 0, 100, 100], el("s"));
    expect(hit(s, 50, 50, 2)).toBe(true);
    expect(hit(s, 50, 0, 2)).toBe(false);
    const line = el("l", { kind: "arrow", w: -100, h: 0 });
    expect(hit(line, -50, 1, 2)).toBe(true);
    expect(topAt([r, { ...r, id: "top", fill: true }], 50, 25, 2)?.id).toBe("top");
    expect(bounds(line).x0).toBeLessThan(-100);
  });

  it("resizes strokes by scaling their points and keeps line direction", () => {
    const s = strokeFrom([0, 0, 100, 50], el("s"));
    const r = resized(s, { x0: 10, y0: 10, x1: 210, y1: 110 });
    expect(r.pts).toEqual([0, 0, 200, 100]);
    const l = resized(el("l", { kind: "line", w: -100, h: 40 }), { x0: 0, y0: 0, x1: 50, y1: 20 });
    expect([l.x, l.w, l.y, l.h]).toEqual([50, -50, 0, 20]);
  });

  it("Shift makes squares and 45° lines", () => {
    expect(constrain("rect", 30, -10)).toEqual([30, -30]);
    const [dx, dy] = constrain("line", 100, 10);
    expect(dy).toBeCloseTo(0, 1);
    expect(dx).toBeCloseTo(Math.hypot(100, 10), 1);
  });

  it("zooms around the pointer and fits content, inside 10–500%", () => {
    const cam = { x: 0, y: 0, z: 1 };
    const z = zoomAt(cam, 2, 100, 50);
    expect(toWorld(z, 100, 50)).toEqual(toWorld(cam, 100, 50));
    expect(zoomAt(cam, 100, 0, 0).z).toBe(5);
    expect(zoomAt(cam, 0.001, 0, 0).z).toBe(0.1);
    const f = fitCam({ x0: 0, y0: 0, x1: 4000, y1: 1000 }, 800, 600);
    expect(f.z).toBeCloseTo(720 / 4000);
    const [sx] = toScreen(f, 2000, 500);
    expect(sx).toBeCloseTo(400);
    expect(fitCam(null, 800, 600).z).toBe(1);
  });

  it("thins points and wraps text", () => {
    const pts = Array.from({ length: 400 }, (_, i) => (i % 2 ? 0 : i * 0.1));
    expect(thinPts(pts, 2).length).toBeLessThan(pts.length);
    expect(wrapText("one two three", 7, (s) => s.length)).toEqual(["one two", "three"]);
    expect(wrapText("abcdefghij", 4, (s) => s.length)).toEqual(["abcd", "efgh", "ij"]);
    expect(textDir("  שלום world")).toBe("rtl");
    expect(textDir("x = שלום")).toBe("ltr");
  });

  it("counts authors and exports SVG without raw markup from text", () => {
    let cv = upsert(emptyCanvas(), el("a1"));
    cv = upsert(cv, el("b1", { by: by("b", "Noa") }));
    cv = upsert(cv, el("b2", { by: by("b", "Noa"), kind: "text", text: '<script>alert(1)</script> "x"', fs: 20 }));
    expect(authors(cv).map((a) => [a.name, a.count])).toEqual([["Noa", 2], ["Dana", 1]]);
    const svg = toSVG(Object.values(cv.els), { x0: 0, y0: 0, x1: 200, y1: 100 });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg.startsWith("<svg")).toBe(true);
  });
});
