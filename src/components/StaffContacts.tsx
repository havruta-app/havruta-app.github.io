/**
 * The course's lecturers and TAs in the header, with email when the university shows it to students.
 * Comes from the Moodle participant list (refreshed when the course opens); kept on this device only.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { staffOf } from "../courses/staff";
import { safeHref } from "../lib/safe";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export function StaffContacts({ courseId }: { courseId: string }) {
  const { t } = useTranslation();
  const list = useLiveQuery(() => staffOf(courseId), [courseId]) ?? [];
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // The course header clips its content, so the list is drawn above the page and placed under the button.
  const [pos, setPos] = useState<{ top: number; start: number } | null>(null);
  const phone = typeof window !== "undefined" && window.innerWidth < 640;
  useLayoutEffect(() => {
    if (!open || phone) return;
    const place = () => {
      const r = btn.current?.getBoundingClientRect();
      if (!r) return;
      const rtl = document.documentElement.dir === "rtl";
      const width = Math.min(288, window.innerWidth - 16);
      const start = Math.max(8, Math.min(rtl ? window.innerWidth - r.right : r.left, window.innerWidth - width - 8));
      setPos({ top: r.bottom + 6, start });
    };
    place();
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, phone]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } return; }
      const target = e.target as Node;
      if (!box.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  if (!list.length) return null;
  const first = list[0];
  const copy = async (email: string) => { try { await navigator.clipboard.writeText(email); toast(t("common.copied")); } catch { /* the address is visible to copy by hand */ } };
  return (
    <div ref={box} className="relative">
      <button ref={btn} type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="inline-flex max-w-full items-center gap-1 rounded-full bg-white px-2 py-0.5 text-slate-700 hover:bg-white">
        <span aria-hidden><AppIcon n="cap" /></span>
        <span className="truncate">{list.length === 1 ? first.name : t("staffc.count", { count: list.length })}</span>
        {list.some((s) => s.email) && <span aria-hidden>· <AppIcon n="mail" /></span>}
        <span aria-hidden className="text-slate-400"><AppIcon n="chevron" /></span>
      </button>
      {open && (phone || pos) && createPortal(<>
        {phone && <div aria-hidden className="fixed inset-0 z-40 bg-slate-900/40" />}
        <div ref={panel} role="dialog" aria-label={t("staffc.title")}
          className={phone
            ? "fixed inset-x-0 bottom-0 z-50 max-h-[75dvh] animate-fade-up overflow-y-auto rounded-t-2xl bg-white p-3 pb-6 shadow-xl"
            : "fixed z-50 max-h-[70dvh] w-72 animate-pop overflow-y-auto rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-200"}
          style={phone || !pos ? undefined : { top: pos.top, insetInlineStart: pos.start }}>
          <div className="flex items-center px-2 pb-1 pt-1">
            <span className="flex-1 text-xs font-semibold text-slate-500">{t("staffc.title")}</span>
            {phone && <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>}
          </div>
          <ul className="space-y-0.5">
            {list.map((s, i) => (
              <li key={i} className="rounded-xl px-2 py-2 hover:bg-slate-50">
                <div className="break-words text-sm font-medium text-slate-800">{s.name}</div>
                {s.role && <div className="text-xs text-slate-500">{s.role}</div>}
                {s.email ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <a href={`mailto:${encodeURIComponent(s.email).replace(/%40/g, "@")}`} className="break-all text-xs text-brand-700 hover:underline" dir="ltr">{s.email}</a>
                    <button type="button" onClick={() => void copy(s.email!)} className="rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"><AppIcon n="copy" /> {t("common.copy")}</button>
                  </div>
                ) : <div className="mt-0.5 text-[11px] text-slate-400">{t("staffc.noEmail")}</div>}
                {s.hours && <div className="mt-1 break-words text-xs text-slate-600"><AppIcon n="clock" /> {t("staffc.hours")}: <bdi>{s.hours}</bdi></div>}
                {s.room && <div className="break-words text-xs text-slate-600"><AppIcon n="place" /> {t("staffc.room")}: <bdi>{s.room}</bdi></div>}
                {safeHref(s.zoom) && <a href={safeHref(s.zoom)} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-block text-xs text-brand-700 hover:underline"><AppIcon n="video" /> {t("staffc.zoom")}</a>}
              </li>
            ))}
          </ul>
        </div>
      </>, document.body)}
    </div>
  );
}
