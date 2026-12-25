/** The see-through layer over a page: shows the marks and takes the pen, the highlighter, comments, stamps and the eraser. */
import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  HL_W, INKS, PEN_W, SIGNS, STAMP_H, TEXT_H, dropMark, editDoc, fitNote, hitMark, isPoints, isRtl, level, markBox, markId, putMark, setTool, stampColor, thin, toPage, useDoc, useTool, wrapNote,
  type Ink, type Mark, type Note,
} from "./annotate";

const NONE: Mark[] = [];
const line = (m: Ink, W: number, H: number) => { let d = ""; for (let i = 0; i < m.pts.length; i += 2) d += `${i ? "L" : "M"}${(m.pts[i] * W).toFixed(1)} ${(m.pts[i + 1] * H).toFixed(1)}`; return m.pts.length === 2 ? `${d}h.01` : d; };
const InkPath = memo(function InkPath({ m, W, H }: { m: Ink; W: number; H: number }) {
  return <path d={line(m, W, H)} fill="none" stroke={m.c} strokeWidth={m.w * W} strokeLinecap={m.hl ? "butt" : "round"} strokeLinejoin="round" opacity={m.hl ? 0.42 : 1} style={m.hl ? { mixBlendMode: "multiply" } : undefined} />;
});

/** `w`×`h` is the page's box on screen, turned by `rot`; marks are drawn on the upright page inside it. */
export function MarkLayer({ dkey, page, w, h, rot }: { dkey: string; page: number; w: number; h: number; rot: number }) {
  const { t } = useTranslation();
  const list = useDoc(dkey).pages[page] ?? NONE;
  const tl = useTool(), tool = tl.tool;
  const root = useRef<HTMLDivElement>(null), pts = useRef<number[] | null>(null), wiped = useRef(false);
  const [live, setLive] = useState<Ink | null>(null);
  const [edit, setEdit] = useState<Note | null>(null);
  const [drag, setDrag] = useState<{ m: Exclude<Mark, Ink>; dx: number; dy: number } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const W = rot % 180 ? h : w, H = rot % 180 ? w : h, ratio = W / H;
  useEffect(() => { if (tool !== "select") setSel(null); }, [tool]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => { const r = root.current!.getBoundingClientRect(); return toPage(((e.clientX - r.x) / r.width) * w, ((e.clientY - r.y) / r.height) * h, w, h, rot); };
  const put = (m: Mark) => editDoc(dkey, (d) => putMark(d, page, m));
  const wipe = (x: number, y: number) => { const m = hitMark(list, x, y, ratio); if (m) editDoc(dkey, (d) => dropMark(d, page, m.id)); };
  const commit = () => {
    if (!edit) return;
    const text = wrapNote(edit.text), old = list.find((m) => m.id === edit.id);
    setEdit(null);
    if (!text) { if (old) editDoc(dkey, (d) => dropMark(d, page, edit.id)); return; }
    if (!old || (old.k === "text" && old.text !== text)) put(fitNote({ ...edit, text }, ratio));
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || tool === "select" || (e.target as HTMLElement).closest("textarea")) return;
    const [x, y] = at(e);
    if (edit) { commit(); e.preventDefault(); return; }
    if (tool === "place") { if (tl.put) put(fitNote({ id: markId(), k: "text", x, y, text: wrapNote(tl.put.text), c: INKS[0], ded: tl.put.ded }, ratio)); setTool({ tool: "select", put: undefined }); return; }
    if (tool === "stamp") { put({ id: markId(), k: "stamp", x, y, s: tl.stamp, c: stampColor(tl.stamp) }); return; }
    if (tool === "text") { e.preventDefault(); const had = hitMark(list.filter((m) => m.k === "text"), x, y, ratio, 0); setEdit((had as Note) ?? { id: markId(), k: "text", x, y, text: "", c: tl.ink }); return; }
    root.current!.setPointerCapture(e.pointerId);
    if (tool === "eraser") { wiped.current = true; wipe(x, y); return; }
    pts.current = [x, y];
    setLive({ id: markId(), k: "ink", pts: pts.current, c: tool === "hl" ? tl.marker : tl.ink, w: tool === "hl" ? HL_W : PEN_W[tl.width], ...(tool === "hl" ? { hl: true } : {}) });
  };
  const move = (e: React.PointerEvent) => {
    if (wiped.current) return wipe(...at(e));
    if (!pts.current || !live) return;
    const more = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of more.length ? more : [e]) pts.current.push(...at(p));
    setLive({ ...live, pts: [...pts.current] });
  };
  const up = () => {
    wiped.current = false;
    if (live && pts.current) { const p = thin(pts.current); put({ ...live, pts: live.hl ? level(p) : p }); }
    pts.current = null; setLive(null);
  };

  /* Comments and stamps can be moved with the arrow tool. */
  const grab = (m: Exclude<Mark, Ink>) => (e: React.PointerEvent) => {
    if (tool !== "select" || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); (e.currentTarget as HTMLElement).focus?.();
    const [x, y] = at(e); setSel(m.id); setDrag({ m, dx: x - m.x, dy: y - m.y });
  };
  const pull = (e: React.PointerEvent) => { if (!drag) return; const [x, y] = at(e); setDrag({ ...drag, m: { ...drag.m, x: Math.min(1, Math.max(0, x - drag.dx)), y: Math.min(1, Math.max(0, y - drag.dy)) } }); };
  const drop = () => { if (drag) { const old = list.find((m) => m.id === drag.m.id) as Note | undefined; if (old && (old.x !== drag.m.x || old.y !== drag.m.y)) put(drag.m.k === "text" ? fitNote(drag.m, ratio) : drag.m); setDrag(null); } };
  const keys = (m: Exclude<Mark, Ink>) => (e: React.KeyboardEvent) => {
    const step = 0.01, by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); editDoc(dkey, (d) => dropMark(d, page, m.id)); }
    else if (e.key === "Enter" && m.k === "text") { e.preventDefault(); setEdit(m); }
    else if (by[e.key] && !e.altKey) { e.preventDefault(); e.stopPropagation(); put({ ...m, x: Math.min(1, Math.max(0, m.x + by[e.key][0])), y: Math.min(1, Math.max(0, m.y + by[e.key][1])) }); }
  };
  const mine = (m: Exclude<Mark, Ink>) => ({
    tabIndex: tool === "select" ? 0 : -1, onPointerDown: grab(m), onPointerMove: pull, onPointerUp: drop, onPointerCancel: drop, onKeyDown: keys(m),
    onFocus: () => setSel(m.id), onBlur: () => setSel(null), style: { pointerEvents: tool === "select" ? "auto" : "none", cursor: tool === "select" ? "move" : undefined, touchAction: "none", outline: "none" } as React.CSSProperties,
  });
  const shown = drag ? list.map((m) => (m.id === drag.m.id ? drag.m : m)) : list;
  const turn = rot === 90 ? `translate(${w}px,0) rotate(90deg)` : rot === 180 ? `translate(${w}px,${h}px) rotate(180deg)` : rot === 270 ? `translate(0,${h}px) rotate(270deg)` : undefined;
  const em = TEXT_H * W;
  return (
    <div ref={root} dir="ltr" className="mk-layer" data-testid="marks" data-marks={list.length} data-tool={tool} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div style={{ width: W, height: H, transform: turn, transformOrigin: "0 0" }} className="relative">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 overflow-visible" role="group" aria-label={t("marks.layer", { n: page, count: list.length })}>
          {shown.map((m) => {
            if (m.k === "ink") return <InkPath key={m.id} m={m} W={W} H={H} />;
            if (m.k === "text") return null;
            const s = STAMP_H * W, x = m.x * W, y = m.y * H, [x0, y0, x1, y1] = markBox(m, ratio);
            return (
              <g key={m.id} {...mine(m)} role="button" aria-label={t("marks.stampLabel", { s: m.s })}>
                <rect x={x0 * W} y={y0 * H} width={(x1 - x0) * W} height={(y1 - y0) * H} rx={s * 0.2} fill="transparent" stroke={sel === m.id ? "#2563EB" : "none"} strokeDasharray="4 3" />
                {isPoints(m.s) ? <>
                  <rect x={x0 * W} y={y - (y1 - y0) * H * 0.43} width={(x1 - x0) * W} height={(y1 - y0) * H * 0.86} rx={(y1 - y0) * H * 0.43} fill="rgb(255 255 255 / .92)" stroke={m.c} strokeWidth={s * 0.06} />
                  <text x={x} y={y + s * 0.02} fill={m.c} fontSize={s * 0.58} fontWeight="700" textAnchor="middle" dominantBaseline="central" style={{ userSelect: "none" }}>{m.s.replace("-", "−")}</text>
                </> : <path d={SIGNS[m.s] ?? SIGNS["?"]} transform={`translate(${x} ${y}) scale(${s / 24})`} fill="none" stroke={m.c} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />}
              </g>
            );
          })}
          {live && <InkPath m={live} W={W} H={H} />}
        </svg>
        {shown.map((m) => m.k === "text" && m.id !== edit?.id && (
          <div key={m.id} className="mk-at" style={{ transform: `translate(${m.x * W}px,${m.y * H}px)` }}>
            <div {...mine(m)} role="button" aria-label={t("marks.noteLabel", { text: m.text })} onDoubleClick={() => { if (tool === "select") setEdit(m); }} dir={isRtl(m.text) ? "rtl" : "ltr"}
              className="mk-note" style={{ ...mine(m).style, fontSize: em, color: m.c, borderColor: m.c, outline: sel === m.id ? "2px dashed #2563EB" : "none", outlineOffset: 2 }}>{m.text}</div>
          </div>
        ))}
        {edit && (
          <div className="mk-at" style={{ transform: `translate(${Math.min(edit.x * W, W - Math.min(W, 190))}px,${edit.y * H}px)`, zIndex: 3 }}>
            <textarea autoFocus dir="auto" value={edit.text} maxLength={600} rows={Math.max(2, edit.text.split("\n").length + 1)} aria-label={t("marks.tool.text")} placeholder={t("marks.textPh")}
              onChange={(e) => setEdit({ ...edit, text: e.target.value })} onBlur={commit}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); commit(); } }}
              className="mk-note resize" style={{ fontSize: Math.max(14, em), color: edit.c, borderColor: edit.c, width: Math.min(W, Math.max(190, em * 16)), pointerEvents: "auto" }} />
          </div>
        )}
      </div>
    </div>
  );
}
