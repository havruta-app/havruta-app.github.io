/** The marking tools above a page, and the button that downloads the marked file. */
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AttachContext } from "./attach";
import { canMake, type Make, INKS, MARKERS, PEN_W, STAMPS, clearPage, countMarks, editDoc, getDoc, markSaved, pointsStamp, redo, setTool, stampColor, undo, useDoc, useTool, type Tool } from "./annotate";
import { gradedName } from "./gradedName";
import { AppIcon } from "../components/ui/AppIcons";
import { toast } from "../components/fx";

const KEYS: Record<string, Tool> = { KeyV: "select", KeyP: "pen", KeyH: "hl", KeyT: "text", KeyS: "stamp", KeyE: "eraser" };
const TOOLS: [Tool, string, string][] = [["select", "pointer", "V"], ["pen", "pencil", "P"], ["hl", "mark", "H"], ["text", "text", "T"], ["stamp", "checkCircle", "S"], ["eraser", "eraser", "E"]];
export const typing = (e: Event) => { const el = e.target as HTMLElement; return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); };

export function MarkBar({ dkey, page, name, make }: { dkey: string; page: number; name: string; make: Make }) {
  const { t } = useTranslation();
  const doc = useDoc(dkey), tl = useTool(), count = countMarks(doc.pages);
  const [menu, setMenu] = useState<"" | "style" | "stamps">("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null), attach = useContext(AttachContext);
  useEffect(() => { canMake(dkey, name, make); }); // so it can go to Moodle with the grade, also from another file's tab
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(""); };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [menu]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector("[aria-modal=true]:not([data-desk])")) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyZ" || e.code === "KeyY")) { e.preventDefault(); editDoc(dkey, e.code === "KeyY" || e.shiftKey ? redo : undo); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !KEYS[e.code]) return;
      e.preventDefault(); setTool({ tool: KEYS[e.code] });
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [dkey]);

  const pick = (tool: Tool) => { setTool({ tool }); setMenu(tool === "stamp" && (menu !== "stamps" || tl.tool !== "stamp") ? "stamps" : ""); };
  const addCustom = () => { const s = pointsStamp(custom); if (!s) { toast(t("marks.badPoints")); return; } setTool({ tool: "stamp", stamp: s }); setCustom(""); setMenu(""); };
  async function exportIt() {
    setBusy(true);
    try {
      const pages = getDoc(dkey).pages, r = await make(pages), file = gradedName(name);
      const url = URL.createObjectURL(new Blob([r.bytes as BlobPart], { type: "application/pdf" })), a = document.createElement("a");
      a.href = url; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (getDoc(dkey).pages === pages) markSaved(dkey);
      toast(t(r.redrawn ? "marks.savedRedrawn" : "marks.saved", { file }), 4000);
    } catch { toast(t("marks.failed"), 5000); } finally { setBusy(false); }
  }
  const hl = tl.tool === "hl", colors: readonly string[] = hl ? MARKERS : INKS, color = hl ? tl.marker : tl.ink;
  const btn = (on: boolean) => `mk-btn ${on ? "bg-brand-100 text-brand-800" : "text-slate-600 hover:bg-slate-100"}`;
  const act = (n: string, label: string, run: () => void, off: boolean, hint = "") => <button type="button" className={btn(false)} disabled={off} onClick={run} aria-label={label} title={hint ? `${label} (${hint})` : label}><AppIcon n={n} /></button>;
  const pop = (label: string, children: ReactNode) => <div role="group" aria-label={label} className="absolute top-full z-30 mt-1 animate-pop rounded-xl border border-slate-200 bg-white p-2 shadow-xl">{children}</div>;
  return (
    <div ref={box} className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-white px-2 py-1" role="toolbar" aria-label={t("marks.bar")} onKeyDown={(e) => { if (e.key === "Escape" && menu) { e.stopPropagation(); setMenu(""); } }}>
      {TOOLS.map(([id, icon, key]) => (
        <span key={id} className={id === "stamp" ? "relative" : undefined}>
          <button type="button" className={btn(tl.tool === id)} aria-pressed={tl.tool === id} aria-label={t(`marks.tool.${id}`)} title={`${t(`marks.tool.${id}`)} (${key})`} onClick={() => pick(id)}>
            {id === "stamp" && tl.tool === "stamp" ? <b dir="ltr" style={{ color: stampColor(tl.stamp) }}>{tl.stamp.replace("-", "−")}</b> : <AppIcon n={icon} />}
          </button>
          {id === "stamp" && menu === "stamps" && pop(t("marks.stamps"), <>
            <div className="flex gap-1">{STAMPS.map((s) => <button key={s} type="button" className={`${btn(tl.stamp === s)} text-lg font-bold`} style={{ color: stampColor(s) }} dir="ltr" aria-pressed={tl.stamp === s} aria-label={t("marks.stampLabel", { s })} onClick={() => { setTool({ tool: "stamp", stamp: s }); setMenu(""); }}>{s.replace("-", "−")}</button>)}</div>
            <form className="mt-1 flex items-center gap-1 border-t border-slate-100 pt-2" onSubmit={(e) => { e.preventDefault(); addCustom(); }}>
              <input value={custom} onChange={(e) => setCustom(e.target.value)} inputMode="decimal" dir="ltr" placeholder="−3" aria-label={t("marks.customPoints")} className="min-h-9 w-20 rounded-lg border border-slate-300 bg-white px-2 text-sm" />
              <button type="submit" className="act">{t("marks.usePoints")}</button>
            </form>
          </>)}
        </span>
      ))}
      <span className="relative">
        <button type="button" className={btn(menu === "style")} aria-expanded={menu === "style"} aria-label={t("marks.style")} title={t("marks.style")} onClick={() => setMenu(menu === "style" ? "" : "style")}><span className="h-4 w-4 rounded-full ring-1 ring-slate-300" style={{ background: color }} /></button>
        {menu === "style" && pop(t("marks.style"), <>
          <div className="flex gap-1">{colors.map((c, i) => <button key={c} type="button" className={btn(color === c)} aria-pressed={color === c} aria-label={t(`marks.${hl ? "marker" : "ink"}${i}`)} title={t(`marks.${hl ? "marker" : "ink"}${i}`)} onClick={() => setTool({ ...(hl ? { marker: c } : { ink: c }), tool: hl || tl.tool === "text" ? tl.tool : "pen" })}><span className="h-5 w-5 rounded-full ring-1 ring-slate-300" style={{ background: c }} /></button>)}</div>
          {!hl && <div className="mt-1 flex gap-1 border-t border-slate-100 pt-1">{PEN_W.map((_, i) => <button key={i} type="button" className={btn(tl.width === i)} aria-pressed={tl.width === i} aria-label={t("marks.width", { n: i + 1 })} onClick={() => setTool({ width: i })}><span className="rounded-full" style={{ width: 4 + i * 4, height: 4 + i * 4, background: tl.ink }} /></button>)}</div>}
        </>)}
      </span>
      <span className="flex min-w-0 grow items-center gap-0.5">
      {act("undo", t("marks.undo"), () => editDoc(dkey, undo), !doc.undo.length, "Ctrl+Z")}
      {act("redo", t("marks.redo"), () => editDoc(dkey, redo), !doc.redo.length, "Ctrl+Y")}
      {act("trash", t("marks.clear"), () => { if (confirm(t("marks.clearConfirm", { n: page }))) editDoc(dkey, (d) => clearPage(d, page)); }, !doc.pages[page]?.length)}
      {attach && count > 0 && <button type="button" aria-pressed={attach.on} onClick={attach.toggle} data-testid="attach-marked" title={t(attach.on ? "attach.onHint" : "attach.offHint")}
        className={`ms-auto inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11px] font-medium sm:text-xs ${attach.on ? "bg-emerald-50 text-emerald-800" : "text-slate-600 hover:bg-slate-100"}`}>
        <AppIcon n={attach.on ? "check" : "clip"} /> {t("attach.bar")}</button>}
      <button type="button" onClick={() => void exportIt()} disabled={!count || busy} title={count ? t("marks.keepHint") : t("marks.exportHint")} data-testid="export-marked"
        className={`${attach && count > 0 ? "" : "ms-auto "}inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-700 px-2 text-[11px] sm:px-3 sm:text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-40`}>
        <AppIcon n="download" /> {busy ? t("marks.making") : t("marks.export")}{count > 0 && <span className="rounded-full bg-white/20 px-1.5 tabular-nums" aria-label={t("marks.count", { count })}>{count}</span>}
      </button>
      </span>
    </div>
  );
}
