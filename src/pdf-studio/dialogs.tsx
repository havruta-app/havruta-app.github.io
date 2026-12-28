/** The studio's windows: a formula, cropping a picture, a new page, two versions of a file, and its settings. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { Button, Textarea } from "../components/ui";
import { makeMath, mathFor } from "./engine/mathCanvas";
import type { Look, Pic } from "./engine/model";
import { Ic } from "./icons";
import { PaperPick } from "./PaperPick";
import { DOCKS, INK, setPrefs, usePrefs } from "./prefs";
import type { Session } from "./session";
import { KEYS } from "./Toolbar";

const SNIPPETS: [string, string][] = [["\\frac{a}{b}", "\\frac{▮}{}"], ["\\sum", "\\sum_{i=1}^{n} ▮"], ["\\int", "\\int_{a}^{b} ▮ \\, dx"], ["x^2", "^{▮}"], ["x_i", "_{▮}"], ["\\sqrt{x}", "\\sqrt{▮}"], ["\\lim", "\\lim_{x \\to \\infty} ▮"], ["E[X]", "E[X]▮"], ["\\mathbb{P}", "\\mathbb{P}(▮)"], ["\\mathbb{R}", "\\mathbb{R}▮"], ["\\vec{v}", "\\vec{▮}"], ["\\nabla", "\\nabla ▮"], ["\\dot{x}", "\\dot{▮}"], ["\\hat{x}", "\\hat{▮}"], ["\\mathcal{L}", "\\mathcal{L}\\{▮\\}"], ["e^{j\\omega t}", "e^{j\\omega t}▮"], ["\\angle", "\\angle ▮^{\\circ}"], ["\\Omega", "\\Omega ▮"], ["\\partial", "\\frac{\\partial ▮}{\\partial x}"], ["\\leq", "\\leq ▮"], ["\\neq", "\\neq ▮"], ["\\in", "\\in ▮"], ["\\to", "\\to ▮"], ["\\Rightarrow", "\\Rightarrow ▮"], ["\\alpha", "\\alpha ▮"], ["\\lambda", "\\lambda ▮"], ["\\sigma", "\\sigma ▮"], ["\\binom{n}{k}", "\\binom{n}{k}▮"], ["\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "\\begin{pmatrix} ▮ & b \\\\ c & d \\end{pmatrix}"]];
function Shown({ tex, c, big, onSize }: { tex: string; c: string; big?: boolean; onSize?: (s: { w: number; h: number } | null) => void }) {
  const box = useRef<HTMLSpanElement>(null), [bad, setBad] = useState(false), tell = useRef(onSize); tell.current = onSize;
  useEffect(() => { let on = true; const id = setTimeout(() => void makeMath(tex, c).catch(() => null).then((m) => { if (!on) return; setBad(!m && !!tex.trim()); tell.current?.(m && { w: m.w, h: m.h }); const el = box.current; if (!el) return; if (!m) { if (!tex.trim()) el.replaceChildren(); return; } const cv = document.createElement("canvas"); const h = m.h * (big ? 26 : 15), dpr = Math.min(3, window.devicePixelRatio || 1), pic = mathFor(m, ((h * m.w) / m.h) * dpr); cv.width = Math.ceil(((h * m.w) / m.h) * dpr); cv.height = Math.ceil(h * dpr); const cx = cv.getContext("2d")!; cx.imageSmoothingQuality = "high"; cx.drawImage(pic, 0, 0, cv.width, cv.height); cv.style.height = `${h}px`; cv.style.width = `${(h * m.w) / m.h}px`; cv.style.maxWidth = "100%"; cv.style.objectFit = "contain"; el.replaceChildren(cv); }), big ? 120 : 0); return () => { on = false; clearTimeout(id); }; }, [tex, c, big]);
  return <span ref={box} className="ps-math" data-bad={bad || undefined} aria-hidden />;
}
export function MathDialog({ tex: init, c: color, onDone, onClose }: { tex: string; c: string; onDone: (tex: string, c: string, size: { w: number; h: number }) => void; onClose: () => void }) {
  const { t } = useTranslation(), [tex, setTex] = useState(init), [c, setC] = useState(color), [size, setSize] = useState<{ w: number; h: number } | null>(null), ta = useRef<HTMLTextAreaElement>(null);
  const put = (s: string) => { const el = ta.current!, a = el.selectionStart, b = el.selectionEnd, i = s.indexOf("▮"), mid = tex.slice(a, b), add = s.replace("▮", mid); setTex(tex.slice(0, a) + add + tex.slice(b)); requestAnimationFrame(() => { el.focus(); const at = a + i + mid.length; el.setSelectionRange(at, at); }); };
  return (
    <Modal title={<><Ic n="sigma" /> {t("pdfst.math.title")}</>} onClose={onClose} wide>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (size) onDone(tex.trim(), c, size); }}>
        <div className="ps-snips" role="group" aria-label={t("pdfst.math.snippets")}>{SNIPPETS.map(([show, s]) => <button key={show} type="button" title={show} aria-label={show} onMouseDown={(e) => e.preventDefault()} onClick={() => put(s)}><Shown tex={show} c="#475569" /></button>)}</div>
        <Textarea ref={ta} dir="ltr" rows={3} autoFocus value={tex} onChange={(e) => setTex(e.target.value)} className="font-mono" placeholder="\int_0^1 x^2 \, dx" aria-label={t("pdfst.math.code")} spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        <div className="ps-preview" aria-live="polite">{tex.trim() ? <Shown big tex={tex} c={c} onSize={setSize} /> : <span className="text-slate-500">{t("pdfst.math.empty")}</span>}{tex.trim() && !size && <p className="text-xs text-red-700">{t("pdfst.math.bad")}</p>}</div>
        <div className="flex flex-wrap items-center gap-3"><span role="radiogroup" aria-label={t("pdfst.colorLabel")} className="ps-colors">{INK.map((x, i) => <button key={x} type="button" role="radio" aria-checked={c === x} aria-label={t(`pdfst.color.${i}`)} className="ps-dot" style={{ background: x }} onClick={() => setC(x)} />)}</span>
          <Button type="submit" disabled={!size || !tex.trim()} className="ms-auto">{t("pdfst.math.put")}</Button></div>
      </form>
    </Modal>
  );
}

export function CropDialog({ s, o, onDone, onClose }: { s: Session; o: Pic; onDone: (o: Pic) => void; onClose: () => void }) {
  const { t } = useTranslation(), im = s.pics.get(o.a), box = useRef<HTMLDivElement>(null), hold = useRef<HTMLDivElement>(null), [r, setR] = useState<[number, number, number, number]>(o.crop ?? [0, 0, 1, 1]), g = useRef<{ k: number; x: number; y: number; r: typeof r } | null>(null);
  useEffect(() => { if (!im || !hold.current) return; const cv = document.createElement("canvas"); cv.width = im.width; cv.height = im.height; cv.getContext("2d")!.drawImage(im, 0, 0); cv.className = "ps-crop-img"; hold.current.replaceChildren(cv); }, [im]);
  if (!im) return null;
  const down = (k: number) => (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId); g.current = { k, x: e.clientX, y: e.clientY, r }; };
  const move = (e: React.PointerEvent) => {
    const q = g.current, b = box.current!.getBoundingClientRect(); if (!q) return; const dx = (e.clientX - q.x) / b.width, dy = (e.clientY - q.y) / b.height, [x, y, w, h] = q.r, c = (v: number, a: number, z: number) => Math.min(z, Math.max(a, v));
    if (q.k === 4) return setR([c(x + dx, 0, 1 - w), c(y + dy, 0, 1 - h), w, h]);
    let x0 = x, y0 = y, x1 = x + w, y1 = y + h; if (q.k % 2) x1 = c(x1 + dx, x0 + 0.04, 1); else x0 = c(x0 + dx, 0, x1 - 0.04); if (q.k > 1) y1 = c(y1 + dy, y0 + 0.04, 1); else y0 = c(y0 + dy, 0, y1 - 0.04); setR([x0, y0, x1 - x0, y1 - y0]);
  };
  const h = { onPointerMove: move, onPointerUp: () => { g.current = null; }, onPointerCancel: () => { g.current = null; } };
  const save = () => {
    // The picture keeps its size on the page: only the part around it goes.
    const [, , uw, vh] = o.crop ?? [0, 0, 1, 1], [ox, oy] = o.crop ?? [0, 0], W = o.w / uw, H = o.h / vh, w = r[2] * W, hh = r[3] * H;
    onDone({ ...o, crop: r[0] || r[1] || r[2] < 1 || r[3] < 1 ? r : undefined, x: o.rot ? o.x + (o.w - w) / 2 : o.x + (r[0] - ox) * W, y: o.rot ? o.y + (o.h - hh) / 2 : o.y + (r[1] - oy) * H, w, h: hh });
  };
  return (
    <Modal title={<><Ic n="crop" /> {t("pdfst.crop")}</>} onClose={onClose} wide>
      <div className="text-center"><div ref={box} dir="ltr" className="ps-crop"><div ref={hold} />
        <div className="ps-crop-box" style={{ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` }} onPointerDown={down(4)} {...h}>{[0, 1, 2, 3].map((k) => <span key={k} className="ps-knob" style={{ left: `${(k % 2) * 100}%`, top: `${(k >> 1) * 100}%` }} onPointerDown={down(k)} {...h} />)}</div></div></div>
      <div className="flex gap-2"><Button onClick={save}>{t("pdfst.cropDo")}</Button><Button variant="subtle" onClick={() => setR([0, 0, 1, 1])}>{t("pdfst.cropAll")}</Button></div>
    </Modal>
  );
}

export function InsertDialog({ n, like, init, onDone, onClose }: { /** As the page beside it. */ init: Look; /** The new page's number. */ n: number; /** There is a page whose size it can take, and it is not A4. */ like: boolean; onDone: (k: Look, a4: boolean) => void; onClose: () => void }) {
  const { t } = useTranslation(), [k, setK] = useState<Look>(init), [a4, setA4] = useState(false);
  return (
    <Modal title={<><Ic n="addPage" /> {t("pdfst.newPage", { n })}</>} onClose={onClose} wide>
      <PaperPick v={k} on={setK} />
      {like && <div role="radiogroup" aria-label={t("pdfst.pageSize")} className="flex flex-wrap gap-4 text-sm">{[false, true].map((v) => <label key={String(v)} className="flex min-h-9 items-center gap-2"><input type="radio" name="ps-size" checked={a4 === v} onChange={() => setA4(v)} /> {t(v ? "pdfst.sizeA4" : "pdfst.sizeSame")}</label>)}</div>}
      <Button onClick={() => onDone(k, a4)}>{t("pdfst.addPage")}</Button>
    </Modal>
  );
}
/** The paper of pages that are ours: another pattern or colour. What is written stays. */
export function StyleDialog({ init, many, onDone, onClose }: { init: Look | null; /** There is more than one such page. */ many: boolean; onDone: (l: Look, all: boolean) => void; onClose: () => void }) {
  const { t } = useTranslation(), [l, setL] = useState<Look>(init ?? { tpl: "blank" }), [all, setAll] = useState(false);
  return (
    <Modal title={<><Ic n="sheet" /> {t("pdfst.pageStyle")}</>} onClose={onClose} wide>
      {init ? <><PaperPick v={l} on={setL} />{many && <label className="ps-set flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t("pdfst.styleAll")}</label>}<Button onClick={() => onDone(l, all)}>{t("pdfst.styleDo")}</Button></> : <p className="text-sm text-slate-600">{t("pdfst.styleNot")}</p>}
    </Modal>
  );
}
export function ClashDialog({ name, disk, onPick, onClose }: { name: string; disk: boolean; onPick: (k: "copy" | "mine" | "theirs") => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal title={<><Ic n="alert" /> {t("pdfst.clash.title")}</>} onClose={onClose}>
      <p className="text-sm text-slate-600">{t(disk ? "pdfst.clash.disk" : "pdfst.clash.text", { name })}</p>
      <div className="grid gap-2">
        <Button onClick={() => onPick("copy")}>{t("pdfst.clash.copy")}</Button>
        <Button variant="subtle" onClick={() => onPick("mine")}>{t("pdfst.clash.mine")}</Button>
        <Button variant="subtle" onClick={() => { if (confirm(t("pdfst.clash.sure"))) onPick("theirs"); }}>{t(disk ? "pdfst.clash.reload" : "pdfst.clash.theirs")}</Button>
      </div>
      <p className="text-xs text-slate-500">{t("pdfst.clash.safe")}</p>
    </Modal>
  );
}
export function StudioSettings({ phone, onClose }: { phone: boolean; onClose: () => void }) {
  const { t } = useTranslation(), p = usePrefs(), row = "ps-set flex min-h-11 items-center gap-3 text-sm";
  return (
    <Modal title={<><Ic n="sliders" /> {t("pdfst.settings")}</>} onClose={onClose}>
      <label className={row}><input type="checkbox" checked={p.penOnly} onChange={(e) => setPrefs({ penOnly: e.target.checked, penAsked: true })} /><span className="flex-1">{t("pdfst.penOnly")}<small className="block text-slate-500">{t("pdfst.penOnlyHelp")}</small></span></label>
      <label className={row}><input type="checkbox" checked={p.snap} onChange={(e) => setPrefs({ snap: e.target.checked })} /><span className="flex-1">{t("pdfst.snap")}<small className="block text-slate-500">{t("pdfst.snapHelp")}</small></span></label>
      <label className={row}><span className="flex-1">{t("pdfst.barrel")}<small className="block text-slate-500">{t("pdfst.barrelHelp")}</small></span><select value={p.barrel} onChange={(e) => setPrefs({ barrel: e.target.value as "eraser" })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"><option value="eraser">{t("pdfst.tool.eraser")}</option><option value="lasso">{t("pdfst.tool.lasso")}</option></select></label>
      <label className={row}><input type="checkbox" checked={p.lockX} onChange={(e) => setPrefs({ lockX: e.target.checked })} /><span className="flex-1">{t("pdfst.lockX")}<small className="block text-slate-500">{t("pdfst.lockXHelp")}</small></span></label>
      {!phone && <label className={row}><span className="flex-1">{t("pdfst.dockLabel")}</span><select value={p.dock} onChange={(e) => setPrefs({ dock: e.target.value as "top" })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">{DOCKS.map((d) => <option key={d} value={d}>{t(`pdfst.dockAt.${d}`)}</option>)}</select></label>}
      <p className="text-sm text-slate-600"><Ic n="hand" /> {t("pdfst.gestures")}</p>
      {!phone && <details className="text-sm"><summary className="min-h-9 cursor-pointer font-medium">{t("pdfst.keys")}</summary>
        <dl className="grid ps-keys gap-x-4 gap-y-1 pt-2">{Object.entries(KEYS).map(([k, v]) => <div key={k} className="contents"><dt><kbd dir="ltr">{v}</kbd></dt><dd>{t(`pdfst.tool.${k}`)}</dd></div>)}
          {([["Ctrl+Z", "undo"], ["Ctrl+Shift+Z", "redo"], ["Ctrl+S", "saveNow"], ["Ctrl+F", "search"], ["Ctrl+V", "pasteKey"], ["Space", "panKey"]] as const).map(([k, v]) => <div key={k} className="contents"><dt><kbd dir="ltr">{k}</kbd></dt><dd>{t(`pdfst.${v}`)}</dd></div>)}</dl></details>}
    </Modal>
  );
}
