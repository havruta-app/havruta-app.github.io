/**
 * The tools. On a tablet or a computer they stand at the top, or on either side for the hand that does not write.
 * On a phone they are at the bottom, with the less common ones behind one button. What a tool can be set to opens next
 * to it, and closes with another tap on the tool.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ShapeKind } from "./engine/model";
import { Ic } from "./icons";
import { dockAt, HL_SIZES, INK, MARKER, PAPER, PEN_SIZES, RUB_SIZES, setPrefs, usePrefs, type Dock, type Fav, type Pen, type Tool } from "./prefs";
import { toast } from "../components/fx";

const ICON: Record<Tool, string> = { hand: "hand", pen: "ball", hl: "mark", eraser: "eraser", white: "white", shape: "shapes", lasso: "lasso", text: "text", math: "sigma", note: "sticky", img: "image", snip: "snip" };
export const KEYS: Partial<Record<Tool, string>> = { hand: "V", pen: "P", hl: "H", eraser: "E", white: "W", shape: "S", lasso: "L", text: "T", math: "M", note: "N", img: "I", snip: "K" };
const MAIN: Tool[] = ["hand", "pen", "hl", "eraser", "lasso", "text"], REST: Tool[] = ["white", "shape", "math", "note", "img", "snip"];
const ORDER: Tool[] = ["hand", "pen", "hl", "eraser", "white", "shape", "lasso", "text", "math", "note", "img", "snip"];
const SHAPES: [ShapeKind, string][] = [["line", "line"], ["arrow", "arrow"], ["double", "double"], ["rect", "rect"], ["ellipse", "circle"], ["tri", "tri"], ["axes", "axes"]];
/** Pressing a button must not take the keyboard away from a text box that is open. */
const still = (e: React.PointerEvent | React.MouseEvent) => { if (!(e.target as Element).closest("input,select")) e.preventDefault(); };

export function Toolbar({ tool, onTool, canUndo, canRedo, onUndo, onRedo, phone, dock, quiet, canPaste, onPaste, onStyle }: {
  tool: Tool; onTool: (t: Tool) => void; canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; phone: boolean; dock: Dock; /** On a phone something else took the screen. */ quiet: boolean; canPaste: boolean; onPaste: () => void;
  /** A setting that also belongs to the text box in use. */ onStyle: () => void;
}) {
  const { t } = useTranslation(), p = usePrefs(), [opts, setOpts] = useState(false), [more, setMore] = useState(false), [slot, setSlot] = useState(false), bar = useRef<HTMLDivElement>(null);
  const side = !phone && dock !== "top", set: typeof setPrefs = (x) => { setPrefs(x); onStyle(); };
  useEffect(() => { if (phone && quiet) { setOpts(false); setMore(false); } }, [phone, quiet]);
  const has = !["math", "img"].includes(tool) && (tool !== "hand");
  const pick = (x: Tool) => { if (x === tool) { setOpts(!opts); setMore(false); } else { onTool(x); setMore(false); if (phone && REST.includes(x)) setOpts(true); } };
  const Btn = (x: Tool) => <button key={x} type="button" className="ps-tool" aria-pressed={tool === x} data-tool-id={x} title={`${t(`pdfst.tool.${x}`)}${KEYS[x] && !phone ? ` (${KEYS[x]})` : ""}`} aria-label={t(`pdfst.tool.${x}`)} onClick={() => pick(x)}>
    <Ic n={x === "pen" ? { ball: "ball", fountain: "fountain", pencil: "pencilTip" }[p.pen] : ICON[x]} />{(x === "pen" || x === "hl") && <i className="ps-ink" style={{ background: x === "pen" ? p.c : p.hlC }} />}</button>;
  const fits = (f: Fav) => (f.pen === "hl" ? tool === "hl" && p.hlC === f.c && p.hlW === f.w : tool === "pen" && p.pen === f.pen && p.c === f.c && p.w === f.w);
  const fav = (f: Fav, i: number) => <button key={i} type="button" className="ps-fav" data-slot={slot || undefined} aria-pressed={fits(f)} aria-label={t("pdfst.fav", { n: i + 1, what: t(f.pen === "hl" ? "pdfst.tool.hl" : `pdfst.pen.${f.pen}`) })} title={t("pdfst.fav", { n: i + 1, what: t(f.pen === "hl" ? "pdfst.tool.hl" : `pdfst.pen.${f.pen}`) })}
    onClick={() => { if (slot) { setPrefs({ favs: p.favs.map((g, j) => (j !== i ? g : tool === "hl" ? { pen: "hl", c: p.hlC, w: p.hlW } : { pen: p.pen, c: p.c, w: p.w })) }); setSlot(false); toast(t("pdfst.favSaved")); return; } if (f.pen === "hl") { setPrefs({ hlC: f.c, hlW: f.w }); onTool("hl"); } else { setPrefs({ pen: f.pen as Pen, c: f.c, w: f.w }); onTool("pen"); } }}>
    <i style={{ background: f.c, width: f.pen === "hl" ? 20 : 6 + f.w * 2.6, height: f.pen === "hl" ? 10 : 6 + f.w * 2.6, borderRadius: f.pen === "hl" ? 3 : 99, opacity: f.pen === "hl" ? 0.85 : 1 }} /></button>;

  // The handle: pull the tools to another edge.
  const grip = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = bar.current!, area = el.closest(".ps-main")!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); let far = false;
    const mv = (q: PointerEvent) => { far ||= Math.hypot(q.clientX - x0, q.clientY - y0) > 8; el.style.translate = `${q.clientX - x0}px ${q.clientY - y0}px`; }, target = e.currentTarget;
    const up = (q: PointerEvent) => { target.removeEventListener("pointermove", mv); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up); el.style.translate = ""; if (far && q.type === "pointerup") setPrefs({ dock: dockAt(q.clientX, q.clientY, area, document.documentElement.dir === "rtl") }); else if (!far) setPrefs({ dock: dock === "top" ? "start" : dock === "start" ? "end" : "top" }); };
    target.addEventListener("pointermove", mv); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  };
  return (
    <div ref={bar} className="ps-bar" data-dock={phone ? "phone" : dock} onMouseDown={still} data-testid="ps-toolbar">
      {opts && has && <div className="ps-opts" role="group" aria-label={t("pdfst.options", { tool: t(`pdfst.tool.${tool}`) })}><Options tool={tool} set={set} slot={slot} onSlot={() => setSlot(!slot)} canPaste={canPaste} onPaste={onPaste} /></div>}
      {phone && more && <div className="ps-opts ps-more" role="group" aria-label={t("pdfst.more")}>{REST.map(Btn)}<span className="ps-sep" />{p.favs.map(fav)}</div>}
      <div role="toolbar" aria-label={t("pdfst.tools")} aria-orientation={side ? "vertical" : "horizontal"} className="ps-tools">
        {!phone && <button type="button" className="ps-tool ps-grip" aria-label={t("pdfst.dock")} title={t("pdfst.dock")} onPointerDown={grip} onClick={(e) => { if (!e.detail) setPrefs({ dock: dock === "top" ? "start" : dock === "start" ? "end" : "top" }); }}><Ic n="grip" /></button>}
        <button type="button" className="ps-tool" disabled={!canUndo} onClick={onUndo} aria-label={t("pdfst.undo")} title={t("pdfst.undo")}><Ic n="undo" /></button>
        <button type="button" className="ps-tool" disabled={!canRedo} onClick={onRedo} aria-label={t("pdfst.redo")} title={t("pdfst.redo")}><Ic n="redo" /></button>
        {!phone && <span className="ps-sep" />}
        {(phone ? MAIN : ORDER).map(Btn)}
        {phone && <button type="button" className="ps-tool" aria-expanded={more} aria-pressed={REST.includes(tool)} aria-label={t("pdfst.more")} onClick={() => { setMore(!more); setOpts(false); }}><Ic n={REST.includes(tool) ? ICON[tool] : "plus"} /></button>}
        {!phone && <><span className="ps-sep" />{p.favs.map(fav)}</>}
      </div>
    </div>
  );
}

function Options({ tool, set, slot, onSlot, canPaste, onPaste }: { tool: Tool; set: typeof setPrefs; slot: boolean; onSlot: () => void; canPaste: boolean; onPaste: () => void }) {
  const { t } = useTranslation(), p = usePrefs();
  const seg = <T extends string>(list: readonly (readonly [T, string, string])[], v: T, on: (v: T) => void, label: string) => <span role="radiogroup" aria-label={label} className="ps-seg">{list.map(([k, icon, name]) => <button key={k} type="button" role="radio" aria-checked={v === k} title={name} aria-label={name} onClick={() => on(k)}><Ic n={icon} /></button>)}</span>;
  const colors = (list: string[], v: string, on: (c: string) => void, names = "color") => <span role="radiogroup" aria-label={t("pdfst.colorLabel")} className="ps-colors">{list.map((c, i) => <button key={c} type="button" role="radio" aria-checked={v === c} aria-label={t(`pdfst.${names}.${i}`)} className="ps-dot" style={{ background: c }} onClick={() => on(c)} />)}
    <label className="ps-dot ps-any" data-on={!list.includes(v) || undefined} style={list.includes(v) ? undefined : { background: v }} title={t("pdfst.anyColor")}><input type="color" value={v} onChange={(e) => on(e.target.value)} aria-label={t("pdfst.anyColor")} /></label></span>;
  const sizes = (list: number[], v: number, on: (n: number) => void, k: number) => <span role="radiogroup" aria-label={t("pdfst.size")} className="ps-colors">{list.map((n) => <button key={n} type="button" role="radio" aria-checked={v === n} aria-label={t("pdfst.sizeN", { n })} className="ps-size" onClick={() => on(n)}><i style={{ width: Math.max(3, n * k), height: Math.max(3, n * k) }} /></button>)}</span>;
  const tog = (on: boolean, run: () => void, icon: string, label: string) => <button type="button" className="ps-toggle" aria-pressed={on} onClick={run}><Ic n={icon} /> {label}</button>;
  const star = <button type="button" className="ps-toggle" aria-pressed={slot} onClick={onSlot} title={t("pdfst.favHelp")}><Ic n="star2" /> {t(slot ? "pdfst.favPick" : "pdfst.favKeep")}</button>;
  const body: Partial<Record<Tool, ReactNode>> = {
    pen: <>{seg([["ball", "ball", t("pdfst.pen.ball")], ["fountain", "fountain", t("pdfst.pen.fountain")], ["pencil", "pencilTip", t("pdfst.pen.pencil")]], p.pen, (pen) => set({ pen }), t("pdfst.tool.pen"))}{sizes(PEN_SIZES, p.w, (w) => set({ w }), 3)}{colors(INK, p.c, (c) => set({ c }))}{tog(p.snap, () => set({ snap: !p.snap }), "shapes", t("pdfst.snap"))}{star}</>,
    hl: <>{colors(MARKER, p.hlC, (hlC) => set({ hlC }), "marker")}{sizes(HL_SIZES, p.hlW, (hlW) => set({ hlW }), 0.7)}{tog(p.hlLine, () => set({ hlLine: !p.hlLine }), "ruler", t("pdfst.straight"))}{star}</>,
    eraser: <>{seg([["stroke", "eraser", t("pdfst.eraseWhole")], ["part", "circle", t("pdfst.erasePart")]], p.eraser, (eraser) => set({ eraser }), t("pdfst.tool.eraser"))}<b>{t(p.eraser === "part" ? "pdfst.erasePart" : "pdfst.eraseWhole")}</b>{p.eraser === "part" && sizes(RUB_SIZES, p.eraserW, (eraserW) => set({ eraserW }), 0.5)}</>,
    white: <>{seg([["brush", "ball", t("pdfst.whiteBrush")], ["rect", "rect", t("pdfst.whiteRect")]], p.white, (white) => set({ white }), t("pdfst.tool.white"))}{p.white === "brush" && sizes([8, 14, 24], p.whiteW, (whiteW) => set({ whiteW }), 0.7)}{tog(p.whitePick, () => set({ whitePick: !p.whitePick }), "palette", t("pdfst.whitePick"))}</>,
    shape: <>{seg(SHAPES.map(([k, i]) => [k, i, t(`pdfst.shape.${k}`)] as const), p.shape, (shape) => set({ shape }), t("pdfst.tool.shape"))}{sizes([1, 1.6, 2.8, 4.5], p.lw, (lw) => set({ lw }), 3)}{colors(INK, p.c, (c) => set({ c }))}{tog(p.dash, () => set({ dash: !p.dash }), "dash", t("pdfst.dashed"))}{tog(p.fill, () => set({ fill: !p.fill }), "fill", t("pdfst.filled"))}</>,
    lasso: <><span>{t("pdfst.lassoHint")}</span>{canPaste && <button type="button" className="ps-toggle" onClick={onPaste}><Ic n="clipboard" /> {t("pdfst.paste")}</button>}</>,
    text: <><select value={p.fs} onChange={(e) => set({ fs: Number(e.target.value) })} aria-label={t("pdfst.fontSize")}>{[9, 11, 12, 14, 18, 24, 32, 44].map((n) => <option key={n} value={n}>{n}</option>)}</select>{tog(p.bold, () => set({ bold: !p.bold }), "bold", t("pdfst.bold"))}{tog(p.italic, () => set({ italic: !p.italic }), "italic", t("pdfst.italic"))}{colors(INK, p.textC, (textC) => set({ textC }))}{tog(p.bg, () => set({ bg: !p.bg }), "fill", t("pdfst.background"))}{tog(p.border, () => set({ border: !p.border }), "rect", t("pdfst.border"))}</>,
    note: <>{colors(PAPER, p.noteC, (noteC) => set({ noteC }), "paper")}<span>{t("pdfst.noteHint")}</span></>,
    snip: <span>{t("pdfst.snipHint")}</span>,
  };
  return <>{body[tool]}</>;
}
