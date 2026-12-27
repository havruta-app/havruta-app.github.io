/** Finding words in the PDF's own text (also when the file keeps Hebrew backwards) and in what was typed on it. */
import { fixVisualHebrew, looksVisualHebrew } from "../study/search";
import type { Page } from "./engine/model";
import { boxOf, type Rect } from "./engine/model";
import type { Session } from "./session";

/** Every letter as it is compared, and where it came from: niqqud and double spaces are skipped. */
export function folded(s: string): { text: string; at: number[] } {
  let text = ""; const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i].normalize("NFKD").replace(/[\u0591-\u05C7\u0300-\u036f]/g, "").toLowerCase();
    for (const x of /\s/.test(c) ? " " : c) { if (x === " " && text.endsWith(" ")) continue; text += x; at.push(i); }
  }
  return { text, at };
}
interface Piece { str: string; x: number; y: number; w: number; h: number; rtl: boolean }
export interface PageText { text: string; pieces: { from: number; to: number; p: Piece }[] }
let ruler: CanvasRenderingContext2D | null | undefined;
/** How much of a piece's width its first `n` letters take: letters are not equally wide. */
function share(s: string, n: number): number {
  if (n <= 0 || n >= s.length) return n <= 0 ? 0 : 1;
  if (ruler === undefined) { ruler = typeof document === "undefined" ? null : document.createElement("canvas").getContext?.("2d") ?? null; if (ruler) ruler.font = "20px Arial, sans-serif"; }
  const all = ruler?.measureText(s).width; return all ? ruler!.measureText(s.slice(0, n)).width / all : n / s.length;
}
/** Where a stretch of the page's text lies, as boxes. */
export function boxesOf(t: PageText, a: number, b: number): Rect[] {
  return t.pieces.flatMap(({ from, to, p }) => {
    const s = Math.max(a, from), e = Math.min(b, to); if (e <= s) return [];
    const u = share(p.str, s - from), v = share(p.str, e - from), x0 = p.rtl ? p.x + p.w * (1 - v) : p.x + p.w * u;
    return [[x0, p.y, x0 + p.w * (v - u), p.y + p.h] as Rect];
  });
}
export function findIn(t: PageText, q: string): Rect[][] {
  const { text, at } = folded(t.text), want = folded(q.trim()).text, out: Rect[][] = []; if (!want) return out;
  for (let i = text.indexOf(want); i >= 0 && out.length < 200; i = text.indexOf(want, i + want.length)) { const r = boxesOf(t, at[i], at[i + want.length - 1] + 1); if (r.length) out.push(r); }
  return out;
}

const kept = new WeakMap<object, Map<string, Promise<PageText>>>();
async function textOf(s: Session, p: Page): Promise<PageText> {
  if (!s.pdf || p.src === null) return { text: "", pieces: [] };
  let m = kept.get(s.pdf); if (!m) kept.set(s.pdf, (m = new Map()));
  const key = `${p.src}/${p.rot}/${p.w}`, had = m.get(key); if (had) return had;
  const pdf = s.pdf, src = p.src, job = (async () => {
    const { Util } = await import("pdfjs-dist"), pg = await pdf.getPage(src + 1), rotation = (pg.rotate + p.rot) % 360, one = pg.getViewport({ scale: 1, rotation }), vp = pg.getViewport({ scale: p.w / one.width, rotation });
    const pieces: PageText["pieces"] = []; let text = "";
    for (const it of (await pg.getTextContent()).items) {
      if (!("str" in it) || !it.str) { if ("hasEOL" in it && it.hasEOL) text += " "; continue; }
      const m2 = Util.transform(vp.transform, it.transform) as number[], h = Math.hypot(m2[2], m2[3]), visual = looksVisualHebrew(it.str), str = visual ? fixVisualHebrew(it.str) : it.str, rtl = /[\u0590-\u08ff]/.test(str);
      const from = text.length; text += str;
      const up = Math.abs(m2[1]) > Math.abs(m2[0]), w = it.width * vp.scale;
      pieces.push({ from, to: text.length, p: up ? { str, x: m2[4] - (m2[1] < 0 ? h : 0), y: m2[1] < 0 ? m2[5] - w : m2[5], w: h, h: w, rtl: false } : { str, x: m2[4], y: m2[5] - h * 0.9, w, h: h * 1.15, rtl } });
      if (it.hasEOL) text += " ";
    }
    return { text, pieces };
  })();
  m.set(key, job); job.catch(() => m!.delete(key)); return job;
}
export interface Found { page: string; i: number; rects: Rect[] }
export async function find(s: Session, q: string, on: (f: Found[], done: boolean) => void, alive: () => boolean) {
  const out: Found[] = [], want = folded(q.trim()).text, pages = s.doc.pages; if (!want) return on([], true);
  for (let i = 0; i < pages.length && alive(); i++) {
    const p = pages[i];
    for (const o of p.objs) if ((o.k === "text" || o.k === "note") && folded(o.text).text.includes(want)) out.push({ page: p.id, i, rects: [boxOf(o)] });
    for (const rects of findIn(await textOf(s, p).catch(() => ({ text: "", pieces: [] })), q)) out.push({ page: p.id, i, rects });
    if (i % 20 === 19 && alive()) on([...out], false);
  }
  if (alive()) on([...out], true);
}
