import { useEffect, useRef, useState, type ReactElement } from "react";
import { AppIcon } from "./ui/AppIcons";

export interface MenuItem<I = string> { icon: I; label: string; run: () => void; danger?: boolean; checked?: boolean }

/** The "⋯" button: everything that is needed now and then, out of the way until asked for. */
export function OverflowMenu({ label, items, up = false, className = "" }: { label: string; items: MenuItem<string | ReactElement>[]; up?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);
  const key = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); box.current?.querySelector("button")?.focus(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const all = [...box.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")], i = all.indexOf(document.activeElement as HTMLElement);
      all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    }
  };
  return (
    <div ref={box} className={`relative ${className}`} onKeyDown={key}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}
        className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100"><AppIcon n="dots" /></button>
      {open && (
        <div role="menu" aria-label={label} className={`absolute end-0 z-40 w-60 max-w-[80vw] animate-pop rounded-xl border border-slate-200 bg-white p-1 shadow-xl ${up ? "bottom-full mb-2" : "top-full mt-1"}`}>
          {items.map((x) => (
            <button key={x.label} type="button" role={x.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={x.checked} onClick={() => { setOpen(false); x.run(); }}
              className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-sm hover:bg-slate-50 ${x.danger ? "text-red-700 hover:bg-red-50" : "text-slate-700"}`}>
              {typeof x.icon === "string" ? <AppIcon n={x.icon} /> : x.icon} <span className="flex-1">{x.label}</span>{x.checked && <AppIcon n="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
