import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { MenuItem } from "../OverflowMenu";
import { AppIcon } from "../ui/AppIcons";

export interface Menu { at: HTMLElement; items: MenuItem[]; label: string }
/** The "⋯" of a row. It floats above the page, so a scrolling list can't cut it. */
export function PopMenu({ at, items, label, onClose }: { at: HTMLElement; items: MenuItem[]; label: string; onClose: () => void }) {
  const { i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => { const r = at.getBoundingClientRect(), w = box.current!.offsetWidth, h = box.current!.offsetHeight; setPos({ top: r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4, left: Math.min(Math.max(8, i18n.dir() === "rtl" ? r.left : r.right - w), innerWidth - w - 8) }); }, [at, i18n]);
  useEffect(() => { if (pos) box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true }); }, [pos]);
  useEffect(() => { const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); }; const from = at.getBoundingClientRect().top, slid = () => { if (Math.abs(at.getBoundingClientRect().top - from) > 8) onClose(); };
    addEventListener("pointerdown", away); addEventListener("scroll", slid, true); return () => { removeEventListener("pointerdown", away); removeEventListener("scroll", slid, true); }; }, [onClose, at]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); at.focus(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")]; all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus(); }
  };
  return createPortal(<div ref={box} role="menu" aria-label={label} onKeyDown={key} className="nt-menu" style={pos ?? { top: 0, left: 0, visibility: "hidden" }}>
    {items.map((x) => <button key={x.label} type="button" role="menuitem" data-danger={x.danger || undefined} onClick={() => { onClose(); x.run(); }}><AppIcon n={x.icon} /> {x.label}</button>)}
  </div>, document.body);
}
