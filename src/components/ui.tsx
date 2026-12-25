import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { AppIcon, IconBadge, type IconName } from "./ui/AppIcons";
import type { Tone } from "./ui/palette";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "subtle" };
export function Button({ variant = "primary", className = "", ...p }: BtnProps) {
  const v = {
    primary: "bg-brand-700 text-white shadow-sm hover:bg-brand-800 disabled:bg-slate-300",
    ghost: "text-brand-700 hover:bg-brand-50",
    subtle: "border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50",
    danger: "bg-red-600 text-white hover:bg-red-700",
  }[variant];
  // One height everywhere: 40px on a computer, 44px under a finger; small ones say so with text-xs or !py-1.
  const h = /text-xs|!py-1/.test(className) ? "min-h-9 md:min-h-8 rounded-lg" : "min-h-11 md:min-h-10 rounded-xl";
  return <button {...p} className={`inline-flex items-center justify-center gap-2 ${h} px-3.5 py-2 text-sm font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${v} ${className}`} />;
}

/** The title of a screen, with its icon in the same color as in the menu. */
export function PageTitle({ n, tone = "sky", children, className = "" }: { n: IconName; tone?: Tone; children: ReactNode; className?: string }) {
  return <h1 className={`flex min-w-0 items-center gap-3 text-2xl font-extrabold text-slate-900 ${className}`}><IconBadge n={n} tone={tone} size={40} className="text-xl" /><span className="min-w-0">{children}</span></h1>;
}

export function Card({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={`card rounded-2xl bg-white p-5 shadow-sm ${className}`} style={style}>{children}</section>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100";
/** Fields that save when you leave them also save on Enter. */
const enterSaves = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.currentTarget.form) e.currentTarget.blur(); };
export const Input = (p: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) => <input {...(p.onBlur && !p.onKeyDown ? { onKeyDown: enterSaves } : {})} {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) => <textarea {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ""}`} />;

export function Alert({ tone = "info", children }: { tone?: "info" | "error" | "success" | "warn"; children: ReactNode }) {
  const c = { info: "bg-sky-50 text-sky-900 border-slate-200", error: "bg-red-50 text-red-800 border-red-200", success: "bg-emerald-50 text-emerald-800 border-emerald-200", warn: "bg-amber-50 text-amber-900 border-amber-200" }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-sm ${c}`}>{children}</div>;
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

export function formatDate(ms: number, lang: string) {
  return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

export function errMsg(e: unknown) { return e instanceof Error ? e.message : String(e); }
