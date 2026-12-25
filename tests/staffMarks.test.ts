import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { clearMarks, clearPage, countMarks, docKey, dropMark, editDoc, emptyDoc, getDoc, hitMark, level, markSaved, pointsStamp, putMark, redo, stampedPoints, thin, toBox, toPage, undo, unsavedMarks, type Mark } from "../src/staff/annotate";
import { annotatedPdf, placeOn, type PageShots } from "../src/staff/exportPdf";
import { gradedName } from "../src/staff/gradedName";
import { endGrading, keepQuote, quoteOf, reviews, withQuotes } from "../src/staff/session";

const stamp = (id: string, s: string, x = 0.5, y = 0.5): Mark => ({ id, k: "stamp", x, y, s, c: "#DC2626" });
const ink = (id: string, pts: number[], w = 0.005): Mark => ({ id, k: "ink", pts, c: "#DC2626", w });
afterEach(() => { endGrading(); vi.restoreAllMocks(); });

describe("mark positions", () => {
  it("are shares of the page, the same at every zoom", () => {
    for (const k of [0.5, 1, 2.75]) expect(toPage(150 * k, 420 * k, 600 * k, 840 * k)).toEqual([0.25, 0.5]);
    expect(toPage(-5, 900, 600, 840)).toEqual([0, 1]);
    expect(toPage(1, 1, 0, 0)).toEqual([0, 0]);
  });
  it("come back to the same place when the page is turned", () => {
    for (const rot of [0, 90, 180, 270]) {
      const [w, h] = rot % 180 ? [840, 600] : [600, 840], [bx, by] = toBox(0.2, 0.7, w, h, rot);
      expect(bx).toBeGreaterThanOrEqual(0); expect(bx).toBeLessThanOrEqual(w); expect(by).toBeLessThanOrEqual(h);
      const [x, y] = toPage(bx, by, w, h, rot);
      expect(x).toBeCloseTo(0.2, 4); expect(y).toBeCloseTo(0.7, 4);
    }
  });
  it("finds the mark under the eraser, the top one first", () => {
    const list = [ink("line", [0.1, 0.1, 0.5, 0.1]), stamp("a", "✓", 0.3, 0.1), stamp("b", "-5", 0.8, 0.8)], ratio = 0.707;
    expect(hitMark(list, 0.3, 0.1, ratio)?.id).toBe("a");
    expect(hitMark(list, 0.45, 0.105, ratio)?.id).toBe("line");
    expect(hitMark(list, 0.83, 0.8, ratio)?.id).toBe("b");
    expect(hitMark(list, 0.5, 0.5, ratio)).toBeUndefined();
  });
  it("keeps a line light, and a nearly straight highlight straight", () => {
    const pts = Array.from({ length: 400 }, (_, i) => (i % 2 ? 0.5 : i * 0.0002));
    expect(thin(pts).length).toBeLessThan(pts.length / 2);
    expect(thin(pts).slice(-2)).toEqual(pts.slice(-2));
    const l = level([0.1, 0.2, 0.3, 0.203, 0.5, 0.201]);
    expect(new Set(l.filter((_, i) => i % 2)).size).toBe(1);
  });
});

describe("editing", () => {
  it("adds, moves, erases, undoes and redoes", () => {
    let d = putMark(putMark(emptyDoc(), 1, stamp("a", "✓")), 2, stamp("b", "-2"));
    expect(countMarks(d.pages)).toBe(2);
    d = putMark(d, 1, stamp("a", "✓", 0.9));
    expect(d.pages[1]).toHaveLength(1); expect((d.pages[1][0] as { x: number }).x).toBe(0.9);
    d = dropMark(d, 2, "b"); expect(d.pages[2]).toBeUndefined();
    d = undo(d); expect(d.pages[2]).toHaveLength(1);
    d = undo(d); expect((d.pages[1][0] as { x: number }).x).toBe(0.5);
    d = redo(redo(d)); expect(d.pages[2]).toBeUndefined();
    expect(redo(d)).toBe(d);
    d = putMark(undo(d), 3, stamp("c", "?")); expect(d.redo).toHaveLength(0);
    d = clearPage(d, 3); expect(d.pages[3]).toBeUndefined(); expect(undo(d).pages[3]).toHaveLength(1);
    expect(dropMark(d, 1, "nope")).toBe(d); expect(clearPage(d, 9)).toBe(d); expect(undo(emptyDoc()).pages).toEqual({});
  });
  it("adds up the deductions stamped on the page", () => {
    expect(stampedPoints({ 1: [stamp("a", "-2"), stamp("b", "✓")], 4: [stamp("c", "-5"), stamp("d", "-1.5")] })).toBe(8.5);
    expect(["-3", "3", "−4", " 2.5 ", "1,5"].map(pointsStamp)).toEqual(["-3", "-3", "-4", "-2.5", "-1.5"]);
    expect(["", "0", "abc", "101", "-", "3-"].map(pointsStamp)).toEqual([null, null, null, null, null, null]);
  });
  it("keeps marks per submission and file, in memory, until grading ends", () => {
    const a = docKey("a1:7", "hw.pdf"), b = docKey("a1:8", "hw.pdf");
    editDoc(a, (d) => putMark(d, 1, stamp("x", "✓")));
    expect(countMarks(getDoc(a).pages)).toBe(1); expect(countMarks(getDoc(b).pages)).toBe(0);
    expect(unsavedMarks()).toBe(true); markSaved(a); expect(unsavedMarks()).toBe(false);
    editDoc(a, undo); expect(unsavedMarks()).toBe(false);
    keepQuote("p1", "student words"); reviews.set("a1:7", { summary: "s", strengths: [], issues: [], feedback: "" });
    expect(withQuotes({ pins: [{ id: "p1" }] as { id: string; quote?: string }[] }).pins[0].quote).toBe("student words");
    endGrading();
    expect(quoteOf({ id: "p1" })).toBeUndefined(); expect(reviews.size).toBe(0); expect(getDoc(a).pages).toEqual({});
    clearMarks();
  });
});

describe("the marked PDF", () => {
  // A 1×1 picture instead of a canvas: what matters is where it goes and which pages change.
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const jpg = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=="), (c) => c.charCodeAt(0));
  const make = async (rot = 0) => { const p = await PDFDocument.create(); for (let i = 0; i < 3; i++) { const q = p.addPage([600, 800]); q.setRotation(degrees(rot)); } return p.save(); };
  const shots = (closed = { n: 0 }): (() => Promise<PageShots>) => async () => ({ count: 2, size: async () => [600, 800], jpeg: async () => jpg, close: () => { closed.n++; } });
  const drawn = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.node.Resources()?.toString().includes("XObject") ?? false);

  it("goes on the original pages; pages without marks stay as they were", async () => {
    const overlay = vi.fn(async () => png), r = await annotatedPdf(await make(), { 2: [stamp("a", "✓")], 3: [] }, shots(), overlay);
    expect(r.redrawn).toBe(false);
    expect(overlay.mock.calls).toEqual([[[stamp("a", "✓")], 600, 800]]);
    expect(await drawn(r.bytes)).toEqual([false, true, false]);
  });
  it("follows the page's own rotation", async () => {
    const overlay = vi.fn(async () => png); await annotatedPdf(await make(90), { 1: [stamp("a", "✓")] }, shots(), overlay);
    expect(overlay).toHaveBeenCalledWith(expect.anything(), 800, 600);
    const b = { x: 10, y: 20, width: 600, height: 800 };
    expect(placeOn(b, 0)).toEqual({ ...b, angle: 0 });
    expect(placeOn(b, 90)).toEqual({ x: 610, y: 20, width: 800, height: 600, angle: 90 });
    expect(placeOn(b, 180)).toEqual({ x: 610, y: 820, width: 600, height: 800, angle: 180 });
    expect(placeOn(b, -90)).toEqual({ x: 10, y: 820, width: 800, height: 600, angle: 270 });
  });
  it("a locked or damaged file is drawn again, so there is always a file", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const closed = { n: 0 }, r = await annotatedPdf(new Uint8Array([1, 2, 3]), { 2: [stamp("a", "✗")] }, shots(closed), async () => png);
    expect(r.redrawn).toBe(true); expect(closed.n).toBe(1); expect(await drawn(r.bytes)).toEqual([true, true]);
    expect((await annotatedPdf(null, {}, shots(), async () => png)).redrawn).toBe(true);
  });
  it("is named after the student's file", () => {
    expect(gradedName("hw 1.pdf")).toBe("hw 1_graded.pdf"); expect(gradedName("סריקה.JPG")).toBe("סריקה_graded.pdf");
    expect(gradedName("a/b.zip/x.pdf")).not.toMatch(/[\\/]/);
  });
});

describe("deductions marked on the page", () => {
  it("are found per submission, follow undo, and are taken off together", async () => {
    const m = await import("../src/staff/annotate");
    m.clearMarks();
    expect(m.dedMarks("a:1")).toBeNull();
    const note = (id: string, ded?: string) => ({ id, k: "text" as const, x: 0.1, y: 0.1, text: "x", c: "#000", ded });
    m.editDoc("a:1|f", (d) => m.putMark(d, 1, note("n1", "d1")));
    m.editDoc("a:1|g", (d) => m.putMark(d, 2, note("n2", "d2")));
    m.editDoc("a:12|f", (d) => m.putMark(d, 1, note("n3", "other")));
    expect(m.dedMarks("a:1")).toBe("d1 d2");
    m.editDoc("a:1|g", m.undo); expect(m.dedMarks("a:1")).toBe("d1");
    m.dropDed("a:1", "d1"); expect(m.dedMarks("a:1")).toBe("");
    expect(m.dedMarks("a:12")).toBe("other");
    m.clearMarks(); expect(m.dedMarks("a:12")).toBeNull();
  });
});
