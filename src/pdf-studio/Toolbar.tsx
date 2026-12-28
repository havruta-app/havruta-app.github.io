/**
 * The tools, in one row. On a tablet or a computer they stand at the top, or on either side for the hand that does not
 * write; on a phone at the bottom. A second tap on the tool in use opens what it can be set to, right beside it, and it
 * closes by itself the moment the pen touches the page.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Graph } from "./engine/graphs";
import type { ShapeKind } from "./engine/model";
import { Ic } from "./icons";
import { Nib, StrokePreview } from "./Pens";
import { dockAt, FAVS_MAX, HL_SIZES, hlNow, INK, isGraph, MARKER, PAPER, PEN_SIZES, PENS, penNow, recall, RUB_SIZES, sameFav, setPrefs, takeFav, usePrefs, type Dock, type Fav, type Tool } from "./prefs";
import { toast } from "../components/fx";

const ICON: Record<Tool, string> = { hand: "hand", pen: "ball", hl: "mark", eraser: "eraser", white: "white", shape: "shapes", lasso: "lasso", text: "text", math: "sigma", note: "sticky", img: "image", snip: "snip" };
export const PEN_ICON = { fountain: "fountain", calli: "calli", ball: "ball", pencil: "pencilTip" };
export const KEYS: Partial<Record<Tool, string>> = { hand: "V", pen: "P", hl: "H", eraser: "E", white: "W", shape: "S", lasso: "L", text: "T", math: "M", note: "N", img: "I", snip: "K" };
const MAIN: Tool[] = ["hand", "pen", "hl", "eraser", "lasso", "text"], WIDE: Tool[] = ["hand", "pen", "hl", "eraser", "lasso", "shape", "text", "math"], ADD: Tool[] = ["img", "note", "snip"], ADD_PHONE: Tool[] = ["shape", "math", ...ADD];
export const SHAPE_ICONS: [ShapeKind | Graph, string][] = [["line", "line"], ["arrow", "arrow"], ["double", "double"], ["rect", "rect"], ["ellipse", "circle"], ["tri", "tri"], ["rhomb", "rhomb"]];
export const GRAPH_ICONS: [ShapeKind | Graph, string][] = [["q4", "q4"], ["axes", "axes"], ["d3", "d3"], ["polar", "polar"], ["sin", "sin"], ["cos", "cos"], ["bell", "bell2"], ["parab", "parab"], ["elbow", "elbow"], ["block", "block"]];
/** Pressing a button must not take the keyboard away from a text box that is open. */
const still = (e: React.PointerEvent | React.MouseEvent) => { if (!(e.target as Element).closest("input,select")) e.preventDefault(); };
export type Pop = null | "opts" | "add";

export function Toolbar({ tool, onTool, pop, setPop, canUndo, canRedo, onUndo, onRedo, phone, dock, canPaste, onPaste, onStyle, onWipe, ruler, onRuler }: {
  tool: Tool; onTool: (t: Tool) => void; pop: Pop; setPop: (p: Pop) => void; canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; phone: boolean; dock: Dock; canPaste: boolean; onPaste: () => void;
  /** A setting that also belongs to the text box in use. */ onStyle: () => void; /** Everything written on the page goes. */ onWipe: () => void; ruler: boolean; onRuler: () => void;
}) {
  const { t } = useTranslation(), p = usePrefs(), bar = useRef<HTMLDivElement>(null), win = useRef<HTMLDivElement>(null), [at, setAt] = useState<React.CSSProperties>({});
  const side = !phone && dock !== "top", set: typeof setPrefs = (x) => { setPrefs(x); onStyle(); }, held: Tool = tool === "white" ? "eraser" : tool, add = phone ? ADD_PHONE : ADD, own = !["math", "img", "hand"].includes(tool), extra = add.includes(tool);
  const pick = (x: Tool) => { if (x === held && x !== "hand") setPop(pop === "opts" ? null : "opts"); else { onTool(x); setPop(null); } };
  // The window stands beside its button, inside the studio.
  useLayoutEffect(() => {
    if (!pop || phone || !win.current || !bar.current) return;
    const b = bar.current.querySelector<HTMLElement>(pop === "add" || extra ? "[data-add-tools]" : `[data-tool-id="${held}"]`)?.getBoundingClientRect(), r = bar.current.getBoundingClientRect(), w = win.current.getBoundingClientRect(), m = bar.current.closest(".ps-main")!.getBoundingClientRect(); if (!b) return;
    setAt(side ? { top: Math.max(m.top + 8, Math.min(m.bottom - w.height - 8, b.top + b.height / 2 - w.height / 2)) - r.top } : { left: Math.max(m.left + 8, Math.min(m.right - w.width - 8, b.left + b.width / 2 - w.width / 2)) - r.left });
  }, [pop, held, side, phone, dock, extra]);
  const label = (x: Tool) => t(`pdfst.tool.${x}`);
  const Btn = (x: Tool) => <button key={x} type="button" className="ps-tool" aria-pressed={held === x} aria-expanded={held === x && own ? pop === "opts" : undefined} data-tool-id={x} title={`${label(x)}${KEYS[x] && !phone ? ` (${KEYS[x]})` : ""}`} aria-label={label(x)} onClick={() => pick(x)}>
    <Ic n={x === "pen" ? PEN_ICON[p.pen] : x === "eraser" && tool === "white" ? ICON.white : ICON[x]} />{(x === "pen" || x === "hl") && <i className="ps-ink" style={{ background: x === "pen" ? p.c : p.hlC }} />}</button>;
  const grip = (e: React.PointerEvent<HTMLButtonElement>) => { // pull the tools to another edge
    const el = bar.current!, area = el.closest(".ps-main")!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); let far = false; setPop(null);
    const mv = (q: PointerEvent) => { far ||= Math.hypot(q.clientX - x0, q.clientY - y0) > 8; el.style.translate = `${q.clientX - x0}px ${q.clientY - y0}px`; }, target = e.currentTarget;
    const up = (q: PointerEvent) => { target.removeEventListener("pointermove", mv); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up); el.style.translate = ""; if (far && q.type === "pointerup") setPrefs({ dock: dockAt(q.clientX, q.clientY, area, document.documentElement.dir === "rtl") }); else if (!far) setPrefs({ dock: dock === "top" ? "start" : dock === "start" ? "end" : "top" }); };
    target.addEventListener("pointermove", mv); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  };
  const tile = (x: Tool) => <button key={x} type="button" className="ps-tile" aria-pressed={tool === x} data-tool-id={x} onClick={() => { onTool(x); setPop(x === "shape" ? "opts" : null); }}><Ic n={ICON[x]} /><span>{label(x)}</span></button>;
  const aid = (on: boolean, icon: string, text: string, run: () => void, id: string) => <button type="button" className="ps-tool ps-aid" aria-pressed={on} aria-label={text} title={text} data-aid={id} onClick={() => { run(); setPop(null); }}><Ic n={icon} /></button>;
  const aids = <>{aid(ruler, "ruler", t("pdfst.ruler"), onRuler, "ruler")}{aid(p.lock, p.lock ? "lock" : "unlock", t("pdfst.lock"), () => setPrefs({ lock: !p.lock }), "lock")}</>;
  return (
    <div ref={bar} className="ps-bar" data-dock={phone ? "phone" : dock} onMouseDown={still} data-testid="ps-toolbar">
      {pop === "opts" && own && <div ref={win} className="ps-opts" style={phone ? undefined : at} role="group" aria-label={t("pdfst.options", { tool: label(tool) })} data-testid="ps-opts"><Options tool={tool} set={set} onTool={onTool} canPaste={canPaste} onPaste={() => { onPaste(); setPop(null); }} onWipe={() => { onWipe(); setPop(null); }} phone={phone} /></div>}
      {pop === "add" && <div ref={win} className="ps-opts ps-add-tools" style={phone ? undefined : at} role="group" aria-label={t("pdfst.more")}><div className="ps-tiles">{add.map(tile)}</div>{phone && <div className="ps-aids">{aids}</div>}</div>}
      <div role="toolbar" aria-label={t("pdfst.tools")} aria-orientation={side ? "vertical" : "horizontal"} className="ps-tools">
        {!phone && <button type="button" className="ps-tool ps-grip" aria-label={t("pdfst.dock")} title={t("pdfst.dock")} onPointerDown={grip} onClick={(e) => { if (!e.detail) setPrefs({ dock: dock === "top" ? "start" : dock === "start" ? "end" : "top" }); }}><Ic n="grip" /></button>}
        {(phone ? MAIN : WIDE).map(Btn)}
        <button type="button" className="ps-tool" data-add-tools aria-expanded={pop === "add"} aria-pressed={extra} aria-label={t("pdfst.more")} title={t("pdfst.more")} onClick={() => setPop(pop === "add" ? null : "add")}><Ic n={extra ? ICON[tool] : "plus"} /></button>
        {!phone && <><span className="ps-sep" />{aids}<span className="ps-sep" /></>}
        <button type="button" className="ps-tool" disabled={!canUndo} onClick={onUndo} aria-label={t("pdfst.undo")} title={t("pdfst.undo")}><Ic n="undo" /></button>
        <button type="button" className="ps-tool" disabled={!canRedo} onClick={onRedo} aria-label={t("pdfst.redo")} title={t("pdfst.redo")}><Ic n="redo" /></button>
      </div>
    </div>
  );
}

/** Colours: the palette, the last ones picked by hand, and any other. */
export function Colors({ list, v, on, names = "color" }: { list: string[]; v: string; on: (c: string) => void; names?: string }) {
  const { t } = useTranslation(), p = usePrefs(), own = p.recent.filter((c) => !list.includes(c)), pick = useRef("");
  return <span role="radiogroup" aria-label={t("pdfst.colorLabel")} className="ps-colors">{list.map((c, i) => <button key={c} type="button" role="radio" aria-checked={v === c} aria-label={t(`pdfst.${names}.${i}`)} className="ps-dot" style={{ background: c }} onClick={() => on(c)} />)}
    {own.map((c) => <button key={c} type="button" role="radio" aria-checked={v === c} aria-label={t("pdfst.recentColor", { c })} className="ps-dot" data-recent style={{ background: c }} onClick={() => on(c)} />)}
    <label className="ps-dot ps-any" title={t("pdfst.anyColor")}><input type="color" value={v} onChange={(e) => { pick.current = e.target.value; on(e.target.value); }} onBlur={() => { if (pick.current) setPrefs({ recent: recall(p.recent, pick.current, list) }); pick.current = ""; }} aria-label={t("pdfst.anyColor")} /><Ic n="plus" /></label></span>;
}
const Slide = ({ label, v, min, max, step, on, show }: { label: string; v: number; min: number; max: number; step: number; on: (n: number) => void; show: string }) => <label className="ps-slide"><span>{label}</span><input type="range" min={min} max={max} step={step} value={v} style={{ "--v": `${((v - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => on(Number(e.target.value))} /><b className="tabular-nums" dir="ltr">{show}</b></label>;

function Options({ tool, set, onTool, canPaste, onPaste, onWipe, phone }: { tool: Tool; set: typeof setPrefs; onTool: (t: Tool) => void; canPaste: boolean; onPaste: () => void; onWipe: () => void; phone: boolean }) {
  const { t } = useTranslation(), p = usePrefs();
  const seg = <T extends string>(list: readonly (readonly [T, string, string])[], v: T, on: (v: T) => void, label: string) => <span role="radiogroup" aria-label={label} className="ps-seg" data-words>{list.map(([k, icon, name]) => <button key={k} type="button" role="radio" aria-checked={v === k} title={name} onClick={() => on(k)}><Ic n={icon} /><span>{name}</span></button>)}</span>;
  const sizes = (list: number[], v: number, on: (n: number) => void, max: number, label = t("pdfst.size")) => <div className="ps-size-row"><Slide label={label} v={v} min={list[0] / 2} max={max} step={list[0] < 2 ? 0.1 : 1} on={on} show={v.toFixed(list[0] < 2 ? 1 : 0)} /><span role="radiogroup" aria-label={label} className="ps-sizes">{list.map((n, i) => <button key={n} type="button" role="radio" aria-checked={v === n} aria-label={t("pdfst.sizeN", { n })} className="ps-size" onClick={() => on(n)}><i style={{ width: 4 + i * 4, height: 4 + i * 4 }} /></button>)}</span></div>;
  const tog = (on: boolean, run: () => void, icon: string, label: string) => <button type="button" className="ps-switch" role="switch" aria-checked={on} onClick={run}><Ic n={icon} /><span>{label}</span><i /></button>;
  const keep = (f: Fav) => { const has = p.favs.some((x) => sameFav(x, f)); return <button type="button" className="ps-line-btn" disabled={has || p.favs.length >= FAVS_MAX} title={t("pdfst.favHelp")} onClick={() => { setPrefs({ favs: [...p.favs, f] }); toast(t("pdfst.favSaved")); }}><Ic n="star2" /> {t(has ? "pdfst.favHas" : "pdfst.favKeep")}</button>; };
  const alpha = (v: number, on: (n: number) => void) => <Slide label={t("pdfst.opacity")} v={Math.round(v * 100)} min={15} max={100} step={5} on={(n) => on(n / 100)} show={`${Math.round(v * 100)}%`} />;
  const pinned = phone && p.favs.length > 0 && <div className="ps-pins" role="group" aria-label={t("pdfst.favs")}>{p.favs.map((f, i) => <button key={i} type="button" className="ps-fav" aria-label={t("pdfst.fav", { n: i + 1, what: t(f.pen === "hl" ? "pdfst.tool.hl" : `pdfst.pen.${f.pen}`) })} onClick={() => { setPrefs(takeFav(f)); onTool(f.pen === "hl" ? "hl" : "pen"); }}><Nib f={f} /></button>)}</div>;
  const grid = (list: typeof SHAPE_ICONS, label: string) => <div><small>{label}</small><div className="ps-shapes" role="radiogroup" aria-label={label}>{list.map(([k, i]) => <button key={k} type="button" role="radio" aria-checked={p.shape === k} aria-label={t(`pdfst.shape.${k}`)} title={t(`pdfst.shape.${k}`)} onClick={() => set({ shape: k })}><Ic n={i} /></button>)}</div></div>;
  const body: Partial<Record<Tool, ReactNode>> = {
    pen: <><div className="ps-nibs" role="radiogroup" aria-label={t("pdfst.tool.pen")}>{PENS.map((k) => <button key={k} type="button" role="radio" aria-checked={p.pen === k} onClick={() => set({ pen: k })}><Nib f={{ pen: k, c: p.c, w: p.w }} /><span>{t(`pdfst.pen.${k}`)}</span></button>)}</div><StrokePreview f={penNow(p)} />{sizes(PEN_SIZES, p.w, (w) => set({ w }), 8)}{p.pen === "fountain" && <Slide label={t("pdfst.feel")} v={p.feel} min={0} max={100} step={5} on={(feel) => set({ feel })} show={`${p.feel}%`} />}{p.pen === "pencil" && alpha(p.pencilA, (pencilA) => set({ pencilA }))}<Colors list={INK} v={p.c} on={(c) => set({ c })} />{pinned}<div className="ps-foot">{tog(p.snap, () => set({ snap: !p.snap }), "shapes", t("pdfst.snap"))}{keep(penNow(p))}</div></>,
    hl: <><StrokePreview f={hlNow(p)} />{seg([["free", "mark", t("pdfst.hlFree")], ["line", "ruler", t("pdfst.hlStraight")]], p.hlLine ? "line" : "free", (v) => set({ hlLine: v === "line" }), t("pdfst.tool.hl"))}{sizes(HL_SIZES, p.hlW, (hlW) => set({ hlW }), 40)}{alpha(p.hlA, (hlA) => set({ hlA }))}<Colors list={MARKER} v={p.hlC} on={(hlC) => set({ hlC })} names="marker" />{pinned}<div className="ps-foot">{!p.hlLine && tog(p.snap, () => set({ snap: !p.snap }), "ruler", t("pdfst.hlHold"))}{keep(hlNow(p))}</div></>,
    eraser: <>{seg([["stroke", "eraser", t("pdfst.eraseWhole")], ["part", "circle", t("pdfst.erasePart")], ["white", "white", t("pdfst.tool.white")]], p.eraser as string, (v) => (v === "white" ? onTool("white") : set({ eraser: v as "part" })), t("pdfst.tool.eraser"))}{p.eraser === "part" && sizes(RUB_SIZES, p.eraserW, (eraserW) => set({ eraserW }), 80, t("pdfst.eraserSize"))}{tog(p.hlOnly, () => set({ hlOnly: !p.hlOnly }), "mark", t("pdfst.hlOnly"))}<button type="button" className="ps-line-btn" data-danger onClick={onWipe}><Ic n="wipe" /> {t(p.hlOnly ? "pdfst.wipeHl" : "pdfst.wipe")}</button></>,
    white: <>{seg([["stroke", "eraser", t("pdfst.eraseWhole")], ["part", "circle", t("pdfst.erasePart")], ["white", "white", t("pdfst.tool.white")]], "white", (v) => { if (v !== "white") { set({ eraser: v as "part" }); onTool("eraser"); } }, t("pdfst.tool.eraser"))}{seg([["brush", "ball", t("pdfst.whiteBrush")], ["rect", "rect", t("pdfst.whiteRect")]], p.white, (white) => set({ white }), t("pdfst.tool.white"))}{p.white === "brush" && sizes([8, 11, 14, 20, 28], p.whiteW, (whiteW) => set({ whiteW }), 40)}{tog(p.whitePick, () => set({ whitePick: !p.whitePick }), "palette", t("pdfst.whitePick"))}</>,
    shape: <>{grid(SHAPE_ICONS, t("pdfst.shapes"))}{grid(GRAPH_ICONS, t("pdfst.graphs"))}{seg([["solid", "minus", t("pdfst.solid")], ["dash", "dash", t("pdfst.dashed")], ["dot", "dots3", t("pdfst.dotted")]], p.line, (line) => set({ line }), t("pdfst.lineKind"))}{sizes([0.8, 1.2, 1.6, 2.8, 4.5], p.lw, (lw) => set({ lw }), 8)}<Colors list={INK} v={p.c} on={(c) => set({ c })} />{(!isGraph(p.shape) || ["polar", "bell", "block", "rhomb"].includes(p.shape)) && tog(p.fill, () => set({ fill: !p.fill }), "fill", t("pdfst.filled"))}</>,
    lasso: <>{seg([["free", "lasso", t("pdfst.pickFree")], ["rect", "rectPick", t("pdfst.pickRect")]], p.pick, (pick) => set({ pick }), t("pdfst.tool.lasso"))}{tog(p.partly, () => set({ partly: !p.partly }), "partly", t("pdfst.partly"))}{canPaste && <button type="button" className="ps-line-btn" onClick={onPaste}><Ic n="clipboard" /> {t("pdfst.paste")}</button>}<p>{t("pdfst.lassoHint")}</p></>,
    text: <TextStyle set={set} />,
    note: <><Colors list={PAPER} v={p.noteC} on={(noteC) => set({ noteC })} names="paper" /><p>{t("pdfst.noteHint")}</p></>,
    snip: <p>{t("pdfst.snipHint")}</p>,
  };
  return <>{body[tool]}</>;
}

const FS = [9, 11, 12, 14, 18, 24, 32, 44];
/** Size, weight, colour and background of a text. The same row stands over a text box while it is written. */
export function TextStyle({ set, slim = false }: { set: typeof setPrefs; slim?: boolean }) {
  const { t } = useTranslation(), p = usePrefs(), step = (d: number) => { const i = FS.findIndex((n) => n >= p.fs), at = i < 0 ? FS.length - 1 : i; set({ fs: FS[Math.max(0, Math.min(FS.length - 1, FS[at] > p.fs && d < 0 ? at - 1 : at + d))] }); }, b = (on: boolean, run: () => void, icon: string, label: string) => <button type="button" className="ps-mini" aria-pressed={on} aria-label={label} title={label} onClick={run}><Ic n={icon} /></button>;
  return <div className="ps-textbar" data-slim={slim || undefined}><span className="ps-step" role="group" aria-label={t("pdfst.fontSize")}><button type="button" className="ps-mini" aria-label={t("pdfst.smaller")} onClick={() => step(-1)}><Ic n="minus" /></button><b className="tabular-nums">{p.fs}</b><button type="button" className="ps-mini" aria-label={t("pdfst.larger")} onClick={() => step(1)}><Ic n="plus" /></button></span>
    <span className="ps-step">{b(p.bold, () => set({ bold: !p.bold }), "bold", t("pdfst.bold"))}{b(p.italic, () => set({ italic: !p.italic }), "italic", t("pdfst.italic"))}{b(p.bg, () => set({ bg: !p.bg }), "fill", t("pdfst.background"))}{b(p.border, () => set({ border: !p.border }), "rect", t("pdfst.border"))}</span>
    <Colors list={slim ? INK.slice(0, 5) : INK} v={p.textC} on={(textC) => set({ textC })} /></div>;
}
