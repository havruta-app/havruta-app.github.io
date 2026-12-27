/**
 * A KaTeX formula as a picture. KaTeX lays it out in the page, and its letters, lines and stretched signs are drawn
 * from there on a canvas: the browser never has to turn HTML into an image, which Safari refuses to give back.
 */
import { loadKatex } from "../../components/Markdown";

export interface MathPic { canvas: HTMLCanvasElement; /** Size in points when the letters are 1 point high. */ w: number; h: number }
const SIZE = 96, made = new Map<string, MathPic>(), waiting = new Map<string, Promise<MathPic | null>>();
const keyOf = (tex: string, c: string) => `${c}|${tex}`;
export const getMath = (tex: string, c: string) => made.get(keyOf(tex, c));

export function makeMath(tex: string, c: string): Promise<MathPic | null> {
  const k = keyOf(tex, c), had = made.get(k);
  if (had) return Promise.resolve(had);
  let p = waiting.get(k);
  if (!p) waiting.set(k, (p = build(tex, c).then((m) => { if (m) made.set(k, m); return m; }).finally(() => waiting.delete(k))));
  return p;
}

async function build(tex: string, c: string): Promise<MathPic | null> {
  const katex = await loadKatex(), host = document.createElement("div");
  host.dir = "ltr"; host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;white-space:nowrap;line-height:1.2;font-size:${SIZE}px;color:${c}`;
  try { katex.render(tex, host, { displayMode: false, throwOnError: true, output: "html", trust: false, maxExpand: 300, maxSize: 20 }); } catch { return null; }
  // The app gives formulas its own colour in the dark; on the page they keep theirs.
  for (const e of host.querySelectorAll<HTMLElement>(".katex")) e.style.setProperty("color", c, "important");
  document.body.append(host);
  try {
    // The style sheet of a first formula, and the letters of this one.
    for (let i = 0; i < 40 && !getComputedStyle(host.querySelector(".katex") ?? host).fontFamily.includes("KaTeX"); i++) await new Promise((r) => setTimeout(r, 25));
    const fonts = new Set<string>();
    for (const e of host.querySelectorAll<HTMLElement>(".katex-html *")) { const s = getComputedStyle(e); fonts.add(`${s.fontStyle} ${s.fontWeight} 20px ${s.fontFamily}`); }
    await Promise.all([...fonts].map((f) => document.fonts?.load(f).catch(() => null)));
    return paint(host, c);
  } finally { host.remove(); }
}

function paint(host: HTMLElement, c: string): MathPic | null {
  const root = host.querySelector<HTMLElement>(".katex-html"); if (!root) return null;
  const glyphs: { s: string; x: number; y: number; font: string; c: string }[] = [], rules: { x: number; y: number; w: number; h: number; c: string }[] = [], signs: { el: SVGSVGElement; r: DOMRect; c: string; clip: DOMRect }[] = [];
  const cv = document.createElement("canvas"), cx = cv.getContext("2d")!;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (l: number, t: number, r: number, b: number) => { x0 = Math.min(x0, l); y0 = Math.min(y0, t); x1 = Math.max(x1, r); y1 = Math.max(y1, b); };
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n: Node | null = root; n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      const s = n.textContent ?? "", p = n.parentElement!; if (!s.replace(/\u200b/g, "").trim()) continue;
      const cs = getComputedStyle(p), font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; cx.font = font;
      range.selectNodeContents(n); const r = range.getBoundingClientRect(), m = cx.measureText(s);
      // The text's box is the font's own height, so the baseline is that far below its top.
      const y = r.top + (r.height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
      glyphs.push({ s, x: r.left, y, font, c: cs.color }); grow(r.left - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent, r.left + Math.max(r.width, m.actualBoundingBoxRight), y + m.actualBoundingBoxDescent);
    } else if (n instanceof SVGSVGElement) {
      const r = n.getBoundingClientRect(), box = n.parentElement!.getBoundingClientRect(), clip = getComputedStyle(n.parentElement!).overflow === "hidden" ? box : r;
      if (r.width && r.height) { signs.push({ el: n, r, c: getComputedStyle(n).color, clip }); grow(Math.max(r.left, clip.left), Math.max(r.top, clip.top), Math.min(r.right, clip.right), Math.min(r.bottom, clip.bottom)); }
    } else if (n instanceof HTMLElement) {
      const cs = getComputedStyle(n), r = n.getBoundingClientRect(), b = parseFloat(cs.borderBottomWidth), e = parseFloat(cs.borderRightWidth);
      if (b > 0 && cs.borderBottomStyle !== "none") { rules.push({ x: r.left, y: r.bottom - b, w: r.width, h: b, c: cs.borderBottomColor }); grow(r.left, r.bottom - b, r.right, r.bottom); }
      if (e > 0 && cs.borderRightStyle !== "none") { rules.push({ x: r.right - e, y: r.top, w: e, h: r.height, c: cs.borderRightColor }); grow(r.right - e, r.top, r.right, r.bottom); }
    }
  }
  if (!(x1 > x0)) return null;
  const pad = SIZE * 0.06; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const k = Math.min(1.5, 4000 / Math.max(x1 - x0, y1 - y0));
  cv.width = Math.ceil((x1 - x0) * k); cv.height = Math.ceil((y1 - y0) * k);
  cx.scale(k, k); cx.translate(-x0, -y0); cx.textBaseline = "alphabetic"; cx.direction = "ltr";
  for (const g of glyphs) { cx.font = g.font; cx.fillStyle = g.c || c; cx.fillText(g.s, g.x, g.y); }
  for (const r of rules) { cx.fillStyle = r.c; cx.fillRect(r.x, r.y, r.w, Math.max(r.h, 1)); }
  for (const { el, r, c: color, clip } of signs) {
    const v = el.viewBox.baseVal, has = v && v.width > 0, slice = /slice/.test(el.getAttribute("preserveAspectRatio") ?? ""), none = el.getAttribute("preserveAspectRatio") === "none";
    const sx = has ? r.width / v.width : 1, sy = has ? r.height / v.height : 1, s = slice ? Math.max(sx, sy) : Math.min(sx, sy), kx = none ? sx : s, ky = none ? sy : s;
    const right = /xMax/.test(el.getAttribute("preserveAspectRatio") ?? ""), mid = /xMid/.test(el.getAttribute("preserveAspectRatio") ?? "xMid");
    const dx = has ? (r.width - v.width * kx) * (right ? 1 : mid ? 0.5 : 0) : 0, dy = has && /YMid|^$/.test(el.getAttribute("preserveAspectRatio") ?? "") ? (r.height - v.height * ky) / 2 : 0;
    cx.save(); cx.beginPath(); cx.rect(clip.left, clip.top, clip.width, clip.height); cx.clip();
    cx.translate(r.left + dx, r.top + dy); cx.scale(kx, ky); if (has) cx.translate(-v.x, -v.y);
    cx.fillStyle = color; for (const p of el.querySelectorAll("path")) cx.fill(new Path2D(p.getAttribute("d") ?? ""));
    for (const l of el.querySelectorAll("line")) { cx.strokeStyle = color; cx.lineWidth = SIZE * 0.046; const q = (a: string, full: number) => { const t = l.getAttribute(a) ?? "0"; return t.endsWith("%") ? (parseFloat(t) / 100) * full : parseFloat(t); }; cx.beginPath(); cx.moveTo(q("x1", r.width), q("y1", r.height)); cx.lineTo(q("x2", r.width), q("y2", r.height)); cx.stroke(); }
    cx.restore();
  }
  return { canvas: cv, w: (x1 - x0) / SIZE, h: (y1 - y0) / SIZE };
}
/** The formula for a place `w` pixels wide. Halved step by step: in one big step thin lines, like the one of a plus, get lost. */
const halves = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
export function mathFor(m: MathPic, w: number): HTMLCanvasElement {
  let c = m.canvas;
  while (c.width > w * 2 && c.width > 8 && c.height > 3) {
    let n = halves.get(c);
    if (!n) { n = document.createElement("canvas"); n.width = Math.ceil(c.width / 2); n.height = Math.ceil(c.height / 2); const cx = n.getContext("2d")!; cx.imageSmoothingQuality = "high"; cx.drawImage(c, 0, 0, n.width, n.height); halves.set(c, n); }
    c = n;
  }
  return c;
}
/** Every formula of these marks, ready to be drawn. */
export const readyMath = (list: { tex: string; c: string }[]) => Promise.all(list.map((m) => makeMath(m.tex, m.c).catch(() => null)));
