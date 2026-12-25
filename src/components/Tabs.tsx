/** Rows of choices: the sliding pill, and the tab row. Apart from ui.tsx, so the first screen doesn't load them. */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon } from "./ui/AppIcons";

/** The lit pill of a row of choices (.seg): slides to the chosen one whenever `at` changes. First child of the row. */
export function Pill({ at }: { at: unknown }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current, row = el?.parentElement;
    if (!el || !row) return;
    const put = () => {
      const on = row.querySelector<HTMLElement>(':scope > :is([aria-selected="true"], [aria-pressed="true"], [aria-checked="true"])');
      el.hidden = !on;
      if (on) { el.style.width = `${on.offsetWidth}px`; el.style.transform = `translateX(${on.offsetLeft}px)`; }
    };
    put();
    const ro = new ResizeObserver(put); ro.observe(row);
    return () => ro.disconnect();
  }, [at]);
  return <span ref={ref} aria-hidden className="seg-on" />;
}

/**
 * A tab row. When the tabs are wider than the page (course tabs on a narrow window) the row scrolls:
 * arrows appear at the ends, a mouse can drag it or use the wheel, and the selected tab is kept in view.
 */
/** On a phone, tabs marked `extra` sit in a "More" menu at the end of the row; the open one stays visible. */
export function Tabs<T extends string>({ value, onChange, items: all, moreLabel }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; icon?: string; badge?: number; extra?: boolean }[]; moreLabel?: string }) {
  const [narrow, setNarrow] = useState(() => matchMedia("(max-width: 639px)").matches);
  const [menu, setMenu] = useState(false);
  useEffect(() => { const m = matchMedia("(max-width: 639px)"), h = () => setNarrow(m.matches); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, []);
  const tucked = moreLabel && narrow ? all.filter((i) => i.extra && i.id !== value) : [];
  const items = all.filter((i) => !tucked.includes(i)), moreBadge = tucked.reduce((n, i) => n + (i.badge ?? 0), 0);
  const row = useRef<HTMLDivElement>(null), thumb = useRef<HTMLSpanElement>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    // The lit pill slides to the selected tab.
    const on = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (on && thumb.current) { thumb.current.style.width = `${on.offsetWidth}px`; thumb.current.style.transform = `translateX(${on.offsetLeft}px)`; }
    const max = el.scrollWidth - el.clientWidth;
    const pos = Math.abs(el.scrollLeft); // negative in RTL
    setEdge((e) => { const n = { start: pos > 2, end: max - pos > 2 }; return n.start === e.start && n.end === e.end ? e : n; });
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, items.length]);
  // Keep the selected tab in view by scrolling the row only (never the page).
  useEffect(() => {
    measure();
    const el = row.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !tab) return;
    const r = el.getBoundingClientRect(), b = tab.getBoundingClientRect();
    if (b.left < r.left + 36) el.scrollLeft -= r.left + 36 - b.left;
    else if (b.right > r.right - 36) el.scrollLeft += b.right - (r.right - 36);
  }, [value]);
  const rtl = () => document.documentElement.dir === "rtl";
  const step = (towardEnd: boolean) => {
    const el = row.current;
    if (!el) return;
    const d = el.clientWidth * 0.7 * (towardEnd ? 1 : -1) * (rtl() ? -1 : 1);
    el.scrollBy({ left: d, behavior: "smooth" });
  };
  const arrow = (towardEnd: boolean) => (
    <button type="button" tabIndex={-1} aria-hidden onClick={() => step(towardEnd)}
      className={`absolute inset-y-0 z-10 hidden w-9 items-center justify-center rounded-2xl bg-white text-slate-500 hover:text-brand-700 sm:flex ${towardEnd ? "end-0" : "start-0"}`}>
      <AppIcon n={towardEnd ? "next" : "prev"} />
    </button>
  );
  return (
    <div className="relative">
      {edge.start && arrow(false)}
      <div ref={row} role="tablist" data-tour="tabs" onScroll={measure}
        onWheel={(e) => { const el = row.current; if (el && el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += (rtl() ? -1 : 1) * e.deltaY; }}
        onPointerDown={(e) => { if (e.pointerType === "mouse" && row.current) drag.current = { x: e.clientX, left: row.current.scrollLeft, moved: false }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d || !row.current) return; const dx = e.clientX - d.x; if (Math.abs(dx) > 5) d.moved = true; if (d.moved) row.current.scrollLeft = d.left - dx; }}
        onPointerUp={() => { setTimeout(() => (drag.current = null)); }}
        onClickCapture={(e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); } drag.current = null; }}
        className="seg">
        <span ref={thumb} aria-hidden className="seg-on" />
        {items.map((it) => (
          <button key={it.id} role="tab" aria-selected={value === it.id} onClick={() => onChange(it.id)} aria-label={it.badge ? `${it.label} (${it.badge})` : it.label}
            className={`relative flex min-h-10 flex-none items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition ${value === it.id ? "text-slate-900" : "text-slate-600 hover:text-slate-900"}`}>
            {it.icon && <span aria-hidden className={value === it.id ? "text-[var(--course-text,var(--color-brand-700))]" : ""}><AppIcon n={it.icon} /></span>}
            {it.label}
            {!!it.badge && <span className={`rounded-full px-1.5 text-[11px] font-semibold ${value === it.id ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-600"}`}>{it.badge}</span>}
          </button>
        ))}
        {tucked.length > 0 && <button type="button" aria-expanded={menu} onClick={() => setMenu(!menu)} className="flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-slate-500"><AppIcon n="dots" /> {moreLabel}{moreBadge > 0 && <span className="rounded-full bg-slate-200 px-1.5 text-[11px] font-semibold text-slate-600">{moreBadge}</span>}</button>}
      </div>
      {menu && tucked.length > 0 && <div className="mt-2 grid grid-cols-2 gap-2" data-testid="more-tabs">{tucked.map((it) => (
        <button key={it.id} type="button" onClick={() => { setMenu(false); onChange(it.id); }} className="flex min-h-11 items-center gap-2 rounded-xl bg-white px-3 text-start text-sm text-slate-700 ring-1 ring-slate-200">{it.icon && <AppIcon n={it.icon} />}{it.label}{!!it.badge && <span className="ms-auto rounded-full bg-slate-200 px-1.5 text-[11px] font-semibold text-slate-600">{it.badge}</span>}</button>))}</div>}
      {edge.end && arrow(true)}
    </div>
  );
}
