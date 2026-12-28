/** The pages in small, with what can be done with each, and the file's own table of contents. */
import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { OverflowMenu } from "../components/OverflowMenu";
import type { Page } from "./engine/model";
import { Ic } from "./icons";
import { pagePicture } from "./render";
import { setPrefs, usePrefs } from "./prefs";
import type { Session, View } from "./session";

export interface PageOps { insert: (at: number) => void; move: (id: string, to: number) => void; rotate: (id: string) => void; copy: (id: string) => void; remove: (id: string) => void; mark: (id: string) => void }
interface Entry { title: string; page: number; depth: number }
const W = 132;

export function SidePanel({ s, view, cur, onGo, ops, onClose, reading, night }: { s: Session; view: View; cur: number; onGo: (i: number) => void; ops: PageOps; onClose: () => void; reading: boolean; night: boolean }) {
  const { t } = useTranslation(), { sorter } = usePrefs(), pages = view.history.doc.pages, [tab, setTab] = useState<"pages" | "marked" | "outline">("pages"), [outline, setOutline] = useState<Entry[]>([]), list = useRef<HTMLOListElement>(null), [drag, setDrag] = useState<string | null>(null), [over, setOver] = useState(-1);
  useEffect(() => { let on = true; setOutline([]); void contents(s).then((o) => { if (on) setOutline(o); }).catch(() => {}); return () => { on = false; }; }, [s, s.pdf]);
  useEffect(() => { list.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: "nearest" }); }, [cur, tab]);
  const shown = pages.map((p, i) => ({ p, i })).filter(({ p }) => tab !== "marked" || p.mark || p.objs.length > 0);
  return (
    <aside className="ps-side-panel" data-grid={sorter || undefined} aria-label={t("pdfst.panel")} data-testid="ps-panel">
      <div className="ps-tabs" role="tablist">
        {(["pages", "marked", ...(outline.length ? ["outline" as const] : [])] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t(`pdfst.tab.${k}`)}</button>)}
        <button type="button" className="ps-mini ms-auto ps-grow" aria-pressed={sorter} onClick={() => setPrefs({ sorter: !sorter })} aria-label={t(sorter ? "pdfst.sorterSmall" : "pdfst.sorter")} title={t(sorter ? "pdfst.sorterSmall" : "pdfst.sorter")}><Ic n={sorter ? "shrink" : "grid"} /></button>
        <button type="button" className="ps-mini" onClick={onClose} aria-label={t("common.close")}><Ic n="x" /></button>
      </div>
      {tab === "outline" ? (
        <ul className="ps-outline">{outline.map((e, k) => { const i = pages.findIndex((p) => p.src === e.page); return <li key={k}><button type="button" disabled={i < 0} style={{ paddingInlineStart: 12 + e.depth * 14 }} onClick={() => onGo(i)}><span dir="auto">{e.title}</span><small>{i >= 0 ? i + 1 : ""}</small></button></li>; })}</ul>
      ) : (
        <ol ref={list} className="ps-thumbs" onClickCapture={() => setTimeout(() => list.current?.querySelector("[role=menu]")?.scrollIntoView({ block: "nearest" }), 220)}>
          {shown.map(({ p, i }) => (
            <li key={p.id} data-i={i} data-over={over === i || undefined} draggable={!reading && tab === "pages"} onDragStart={(e) => { setDrag(p.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDrag(null); setOver(-1); }} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(i); } }} onDrop={(e) => { e.preventDefault(); if (drag) ops.move(drag, i); setDrag(null); setOver(-1); }}>
              <button type="button" className="ps-thumb" aria-current={i === cur ? "page" : undefined} aria-label={t("pdfst.goPage", { n: i + 1 })} onClick={() => onGo(i)}><Thumb s={s} p={p} tick={view.tick} night={night} big={sorter} /></button>
              <div className="ps-thumb-foot">
                <span className="tabular-nums">{i + 1}</span>
                {p.objs.length > 0 && <span className="ps-has" title={t("pdfst.hasMarks")}><Ic n="pencil" /><span className="sr-only">{t("pdfst.hasMarks")}</span></span>}
                <button type="button" className="ps-mini ms-auto" aria-pressed={!!p.mark} aria-label={t("pdfst.bookmark")} title={t("pdfst.bookmark")} onClick={() => ops.mark(p.id)}><Ic n="bookmark" className={p.mark ? "ps-filled" : ""} /></button>
                {!reading && <OverflowMenu up={i > 0 && i === pages.length - 1} label={t("pdfst.pageMenu", { n: i + 1 })} items={[
                  { icon: "plus", label: t("pdfst.insertBefore"), run: () => ops.insert(i) }, { icon: "plus", label: t("pdfst.insertAfter"), run: () => ops.insert(i + 1) },
                  ...(i ? [{ icon: "front", label: t("pdfst.moveUp"), run: () => ops.move(p.id, i - 1) }] : []), ...(i < pages.length - 1 ? [{ icon: "back", label: t("pdfst.moveDown"), run: () => ops.move(p.id, i + 1) }] : []),
                  { icon: "refresh", label: t("pdfst.rotate"), run: () => ops.rotate(p.id) }, { icon: "copy", label: t("pdfst.duplicatePage"), run: () => ops.copy(p.id) },
                  ...(pages.length > 1 ? [{ icon: "trash", label: t("pdfst.deletePage"), run: () => ops.remove(p.id), danger: true }] : []),
                ]} />}
              </div>
            </li>))}
          {!shown.length && <li className="ps-empty">{t("pdfst.noMarked")}</li>}
        </ol>)}
      {!reading && tab === "pages" && <button type="button" className="ps-add" onClick={() => ops.insert(pages.length)}><Ic n="addPage" /> {t("pdfst.addPage")}</button>}
    </aside>
  );
}

const Thumb = memo(function Thumb({ s, p, tick, night, big }: { s: Session; p: Page; tick: number; night: boolean; big: boolean }) {
  const box = useRef<HTMLSpanElement>(null), [near, setNear] = useState(false), drawn = useRef(false);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "300px" }); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => {
    if (!near) return; let on = true;
    const id = setTimeout(() => void pagePicture(s, p, ((big ? 200 : W) * Math.min(2, devicePixelRatio || 1)) / p.w).then((c) => { if (on && c) { c.className = "ps-canvas"; box.current?.replaceChildren(c); drawn.current = true; } }), drawn.current ? 500 : 30);
    return () => { on = false; clearTimeout(id); };
  }, [near, s, p, tick, s.pdf, big]);
  return <span ref={box} className="ps-thumb-page" data-night={night || undefined} style={{ aspectRatio: `${p.w} / ${p.h}` }} />;
});

/** The outline of the file, as a flat list with depths. */
async function contents(s: Session): Promise<Entry[]> {
  const pdf = s.pdf, out: Entry[] = []; if (!pdf) return out;
  type Node = { title: string; dest: string | unknown[] | null; items: Node[] };
  const walk = async (list: Node[], depth: number) => {
    for (const n of list) {
      if (out.length >= 400) return;
      const dest = typeof n.dest === "string" ? await pdf.getDestination(n.dest) : n.dest, ref = dest?.[0];
      const page = typeof ref === "number" ? ref : ref ? await pdf.getPageIndex(ref as Parameters<typeof pdf.getPageIndex>[0]).catch(() => -1) : -1;
      out.push({ title: n.title, page, depth }); if (depth < 4) await walk(n.items ?? [], depth + 1);
    }
  };
  await walk(((await pdf.getOutline()) ?? []) as Node[], 0); return out;
}
