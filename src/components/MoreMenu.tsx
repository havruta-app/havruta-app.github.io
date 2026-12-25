/** "More": secondary actions behind one button. Opens inside the screen on every width; arrows, Escape and a tap outside work. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppIcon, type IconName } from "./ui/AppIcons";

export interface MenuItem { icon: IconName; label: string; onClick?: () => void; href?: string; danger?: boolean; external?: boolean }

/** icon: only the three dots, with the label for screen readers. */
export function MoreMenu({ items, label, small, icon, className = "" }: { items: MenuItem[]; label?: string; small?: boolean; icon?: boolean; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);

  // Keep the list on the screen: it starts at the button's end edge and is nudged back if it would stick out.
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    const r = el.getBoundingClientRect(), W = document.documentElement.clientWidth;
    const dx = r.left < 8 ? 8 - r.left : r.right > W - 8 ? W - 8 - r.right : 0;
    if (dx) el.style.translate = `${dx}px 0`;
    el.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function keys(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    if (e.key === "Tab") { setOpen(false); return; }
    const all = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])], i = all.indexOf(document.activeElement as HTMLElement);
    const to = e.key === "ArrowDown" ? (i + 1) % all.length : e.key === "ArrowUp" ? (i - 1 + all.length) % all.length : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); all[to]?.focus(); }
  }
  const cls = (x: MenuItem) => `flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-start text-sm hover:bg-slate-100 focus-visible:bg-slate-100 ${x.danger ? "text-red-700" : "text-slate-700"}`;

  return (
    <div ref={root} className={`relative ${className}`}>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((x) => !x)} title={icon ? label ?? t("common.more") : undefined} aria-label={icon ? label ?? t("common.more") : undefined}
        className={icon ? "grid h-11 w-11 place-items-center rounded-xl text-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 md:h-10 md:w-10" : small ? "inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900" : "inline-flex min-h-11 md:min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"}>
        {icon ? <AppIcon n="dots" /> : <>{label ?? t("common.more")} <AppIcon n="chevron" /></>}
      </button>
      {open && (
        <div ref={list} role="menu" data-own-esc aria-label={label ?? t("common.more")} onKeyDown={keys}
          className="absolute end-0 top-full z-30 mt-1.5 w-60 max-w-[calc(100vw-1.5rem)] animate-pop rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200">
          {items.map((x) => x.href
            ? <a key={x.label} role="menuitem" href={x.href} {...(x.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={() => setOpen(false)} className={cls(x)}><AppIcon n={x.icon} /> {x.label}</a>
            : <button key={x.label} role="menuitem" type="button" onClick={() => { setOpen(false); x.onClick?.(); }} className={cls(x)}><AppIcon n={x.icon} /> {x.label}</button>)}
        </div>
      )}
    </div>
  );
}
