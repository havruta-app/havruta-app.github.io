/**
 * A summary PDF that was already written on, for demo mode: marker, pen, a formula, notes and a page of squared paper.
 * The marks are put in as a draft, exactly as the studio keeps them between two savings, so everything can be changed.
 */
import { db } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import type { Doc, Ink, Obj } from "../pdf-studio/engine/model";
import { demoPdf } from "./pdf";

const BLUE = "#2563eb", RED = "#dc2626", INK = "#0f172a";
let n = 0;
const id = () => `demo${++n}`;
const ink = (pts: [number, number][], c = BLUE, w = 1.8, pen: Ink["pen"] = "ball"): Ink => ({ id: id(), k: "ink", pen, c, w, pts: pts.flatMap(([x, y], i) => [x, y, pen === "fountain" ? 0.35 + 0.3 * Math.sin(i) : 0.5]) });
const hl = (x0: number, x1: number, y: number, c = "#fde047"): Ink => ink([[x0, y], [x1, y]], c, 17, "hl");
/** A line drawn by hand: not quite straight. */
const hand = (x0: number, y0: number, x1: number, y1: number, c = BLUE): Ink => ink(Array.from({ length: 12 }, (_, i) => [x0 + ((x1 - x0) * i) / 11, y0 + ((y1 - y0) * i) / 11 + Math.sin(i * 1.7) * 0.9]), c);
const ring = (x: number, y: number, r: number, c = INK): Obj => ({ id: id(), k: "shape", s: "ellipse", x: x - r, y: y - r, w: 2 * r, h: 2 * r, rot: 0, c, lw: 1.6 });
const text = (s: string, x: number, y: number, w: number, h: number, fs = 14, more = {}): Obj => ({ id: id(), k: "text", x, y, w, h, rot: 0, text: s, fs, c: INK, ...more });
/** A line of a tree, from the edge of one circle to the edge of the next. */
const link = (x0: number, y0: number, x1: number, y1: number, c?: string) => { const d = Math.hypot(x1 - x0, y1 - y0), a = ((x1 - x0) / d) * 18, b = ((y1 - y0) / d) * 18; return hand(x0 + a, y0 + b, x1 - a, y1 - b, c); };
const node = (s: string, x: number, y: number, c?: string): Obj[] => [ring(x, y, 17, c), text(s, x - 8.4, y - 13.5, 30, 27, 13, { bold: true })];

export async function demoPdfSummary(courseId: string, he: boolean, at: number) {
  const blob = demoPdf(), key = "demo-pdf-summary", rec: MyFile = { id: key, courseId, name: he ? "סיכום הרצאה 2, עצי AVL.pdf" : "Lecture 2 summary, AVL trees.pdf", mime: "application/pdf", kind: "pdf", size: blob.size, blob, source: "import", addedAt: at, lastModified: at, edited: at };
  const page = { w: 595, h: 842, rot: 0 };
  const doc: Doc = { v: 1, pages: [
    { ...page, id: "demo-a", src: 0, mark: true, objs: [
      hl(58, 470, 108), hl(58, 330, 138, "#86efac"), hand(60, 178, 300, 178, RED),
      { id: id(), k: "math", tex: "h \\le 1.44\\,\\log_2 (n+2)", c: INK, x: 180, y: 300, w: 232, h: 29.2, rot: 0 }, { id: id(), k: "shape", s: "rect", x: 166, y: 286, w: 260, h: 58, rot: 0, c: BLUE, lw: 1.6, fill: "#2563eb" },
      text(he ? "חסם על הגובה: לזכור למבחן!" : "The bound on the height: remember for the exam!", he ? 215 : 60, 360, 320, 30, 15, { bold: true, c: RED }),
      { id: id(), k: "note", x: 500, y: 120, w: 170, h: 70, rot: 0, c: "#fef08a", text: he ? "לשאול בתרגול: למה דווקא 1.44?" : "Ask in class: why 1.44?" },
    ] },
    { ...page, id: "demo-b", src: 1, objs: [hl(58, 420, 138, "#7dd3fc"), { id: id(), k: "shape", s: "arrow", x: 300, y: 330, w: 70, h: 0, rot: 0, c: RED, lw: 2 },
      link(170, 290, 210, 330), link(210, 330, 245, 372), ...node("1", 170, 290), ...node("2", 210, 330, RED), ...node("3", 245, 372), link(450, 300, 415, 350), link(450, 300, 488, 350), ...node("2", 450, 300, RED), ...node("1", 415, 350), ...node("3", 488, 350),
      text(he ? "סיבוב שמאלה (מקרה RR)" : "Left rotation (the RR case)", 220, 410, 260, 28, 14, { bg: "#fef9c3" })] },
    { ...page, id: "demo-c", src: null, tpl: "grid", objs: [text(he ? "תרגיל לבית: להכניס 5, 3, 8, 4, 7" : "Homework: insert 5, 3, 8, 4, 7", he ? 215 : 60, 60, 320, 32, 17, { bold: true }), { id: id(), k: "shape", s: "axes", x: 90, y: 480, w: 240, h: 180, rot: 0, c: INK, lw: 1.6 },
      ink(Array.from({ length: 24 }, (_, i) => [96 + i * 9, 640 - Math.log2(1 + i) * 30]), RED, 2.2, "fountain"), link(280, 170, 220, 230), link(280, 170, 345, 230), link(220, 230, 255, 295), link(345, 230, 310, 295), ...node("5", 280, 170), ...node("3", 220, 230), ...node("8", 345, 230), ...node("4", 255, 295), ...node("7", 310, 295)] },
    { ...page, id: "demo-d", src: 2, objs: [hl(58, 400, 138)] },
  ] };
  await db.transaction("rw", db.myFiles, db.pdfDrafts, db.pdfParts, async () => {
    await db.myFiles.put(rec); await db.pdfParts.put({ id: `${key}/base`, file: key, blob }); await db.pdfDrafts.put({ id: key, doc, at, stamp: `${rec.size}:${at}` });
  });
}
