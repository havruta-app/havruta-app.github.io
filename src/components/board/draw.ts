/** Drawing the board elements on a canvas, and reading pictures into it. */
import { bounds, ERASE, INK, INK_DARK0, PAPER, STICKY, textDir, toScreen, wrapText, type Cam, type El } from "../../social/canvas";
import { drawMath } from "../../social/mathBox";
import { squeeze } from "../../social/boardPdf";
import { mathMeasure } from "../BoardMath";

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
export const LH = 1.25;
export const HANDLE = 10;

const images = new Map<string, HTMLImageElement>();
export function imageFor(e: El, onLoad: () => void) {
  let img = images.get(e.id);
  if (!img || img.src !== e.src) {
    img = new Image();
    img.onload = onLoad;
    img.src = e.src ?? "";
    images.set(e.id, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

let measureCtx: CanvasRenderingContext2D | null = null;
export function measurer(fs: number) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  const ctx = measureCtx!;
  ctx.font = `${fs}px ${FONT}`;
  return (s: string) => ctx.measureText(s).width;
}
/** Text box height for its width. */
export function textHeight(e: El) {
  const fs = e.fs ?? 20, pad = e.kind === "sticky" ? 12 : 0;
  const lines = wrapText(e.text ?? "", Math.max(20, e.w - pad * 2), measurer(fs));
  return Math.max(lines.length, 1) * fs * LH + pad * 2;
}

export const inkOf = (c: number, dark: boolean) => (c === ERASE ? (dark ? PAPER.dark : PAPER.light) : c === 0 && dark ? INK_DARK0 : INK[c] ?? INK[0]);

function drawText(ctx: CanvasRenderingContext2D, e: El, x: number, y: number, maxW: number, color: string) {
  const fs = e.fs ?? 20, dir = textDir(e.text ?? "");
  ctx.font = `${fs}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  ctx.direction = dir;
  ctx.textAlign = dir === "rtl" ? "right" : "left";
  const lines = wrapText(e.text ?? "", maxW, (s) => ctx.measureText(s).width);
  lines.forEach((l, i) => ctx.fillText(l, dir === "rtl" ? x + maxW : x, y + i * fs * LH + (fs * (LH - 1)) / 2));
  ctx.direction = "inherit";
}

export function drawEl(ctx: CanvasRenderingContext2D, e: El, dark: boolean, redraw: () => void) {
  const c = inkOf(e.c, dark);
  ctx.globalAlpha = 1;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.setLineDash([]);
  ctx.strokeStyle = c;
  ctx.lineWidth = e.sw;
  const fillShape = () => { if (e.fill) { ctx.save(); ctx.globalAlpha = 0.15; ctx.fillStyle = c; ctx.fill(); ctx.restore(); } };
  switch (e.kind) {
    case "stroke": {
      const p = e.pts ?? [];
      if (e.hl) { ctx.globalAlpha = 0.35; ctx.lineWidth = e.sw * 3; }
      ctx.beginPath();
      ctx.moveTo(e.x + p[0], e.y + p[1]);
      if (p.length === 2) ctx.lineTo(e.x + p[0] + 0.1, e.y + p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(e.x + p[i], e.y + p[i + 1]);
      ctx.stroke();
      break;
    }
    case "rect": ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 4); fillShape(); ctx.stroke(); break;
    case "ellipse": ctx.beginPath(); ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2); fillShape(); ctx.stroke(); break;
    case "diamond":
      ctx.beginPath(); ctx.moveTo(e.x + e.w / 2, e.y); ctx.lineTo(e.x + e.w, e.y + e.h / 2); ctx.lineTo(e.x + e.w / 2, e.y + e.h); ctx.lineTo(e.x, e.y + e.h / 2); ctx.closePath();
      fillShape(); ctx.stroke(); break;
    case "line": case "arrow": {
      const ex = e.x + e.w, ey = e.y + e.h;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(ex, ey); ctx.stroke();
      if (e.kind === "arrow" && (e.w || e.h)) {
        const a = Math.atan2(e.h, e.w), L = Math.max(10, e.sw * 4);
        ctx.beginPath(); ctx.moveTo(ex - L * Math.cos(a - 0.45), ey - L * Math.sin(a - 0.45)); ctx.lineTo(ex, ey); ctx.lineTo(ex - L * Math.cos(a + 0.45), ey - L * Math.sin(a + 0.45)); ctx.stroke();
      }
      break;
    }
    case "frame": {
      ctx.save(); ctx.globalAlpha = 0.05; ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 8); ctx.fill(); ctx.restore();
      ctx.setLineDash([8, 6]); ctx.lineWidth = Math.max(1, e.sw / 2); ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 8); ctx.stroke(); ctx.setLineDash([]);
      if (e.text) {
        const fs = e.fs ?? 16;
        ctx.font = `600 ${fs}px ${FONT}`; ctx.fillStyle = c; ctx.textBaseline = "bottom";
        const dir = textDir(e.text); ctx.direction = dir; ctx.textAlign = dir === "rtl" ? "right" : "left";
        ctx.fillText(e.text, dir === "rtl" ? e.x + e.w : e.x, e.y - 6);
        ctx.direction = "inherit";
      }
      break;
    }
    case "text": if (e.tex) drawMath(ctx, e.text ?? "", e.x, e.y, e.fs ?? 20, c, mathMeasure); else drawText(ctx, e, e.x, e.y, Math.max(20, e.w), c); break;
    case "sticky":
      ctx.save(); ctx.shadowColor = "rgba(15,23,42,0.18)"; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = STICKY[e.c] ?? STICKY[0]; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, 6); ctx.fill(); ctx.restore();
      drawText(ctx, e, e.x + 12, e.y + 12, Math.max(20, e.w - 24), "#1f2937");
      break;
    case "image": {
      const img = imageFor(e, redraw);
      if (img) { ctx.drawImage(img, e.x, e.y, e.w, e.h); if (e.lock) { ctx.lineWidth = 1; ctx.strokeStyle = dark ? "#475569" : "#cbd5e1"; ctx.strokeRect(e.x, e.y, e.w, e.h); } }
      else { ctx.save(); ctx.fillStyle = dark ? "#2b3140" : "#f1f5f9"; ctx.fillRect(e.x, e.y, e.w, e.h); ctx.restore(); }
      break;
    }
  }
  ctx.globalAlpha = 1;
}

/** Corner handles (top-left, top-right, bottom-right, bottom-left) or line ends, in screen coordinates. */
export function handlesOf(e: El, cam: Cam): [number, number][] {
  if (e.kind === "line" || e.kind === "arrow") return [toScreen(cam, e.x, e.y), toScreen(cam, e.x + e.w, e.y + e.h)];
  const b = bounds(e);
  return [toScreen(cam, b.x0, b.y0), toScreen(cam, b.x1, b.y0), toScreen(cam, b.x1, b.y1), toScreen(cam, b.x0, b.y1)];
}

export async function shrinkImage(file: Blob): Promise<{ src: string; w: number; h: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    return squeeze(img, img.naturalWidth, img.naturalHeight, [[1280, 0.82], [960, 0.75], [720, 0.7], [520, 0.65]]);
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

export const download = (href: string, name: string) => { const a = document.createElement("a"); a.href = href; a.download = name; a.click(); };
