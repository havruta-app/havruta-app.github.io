/**
 * A course's tabs: a few main ones, and under the open one its own parts (Study: notes, cards, assistant, exams).
 * A main tab opens the part of it that was open last in this course.
 */
import { useEffect } from "react";
import { Tabs } from "./Tabs";

export interface Part<T extends string> { id: T; label: string; badge?: number; quiet?: boolean }
export interface TabGroup<T extends string> { id: string; label: string; icon: string; tabs: Part<T>[] }

const last = new Map<string, string>();

export function CourseTabs<T extends string>({ value, onChange, groups, memory }: { value: T; onChange: (v: T) => void; groups: TabGroup<T>[]; memory: string }) {
  const open = groups.find((g) => g.tabs.some((x) => x.id === value)) ?? groups[0];
  useEffect(() => { last.set(`${memory}:${open.id}`, value); }, [memory, open.id, value]);
  const pick = (id: string) => {
    if (id === open.id) return;
    const g = groups.find((x) => x.id === id)!, was = last.get(`${memory}:${id}`);
    onChange((g.tabs.find((x) => x.id === was) ?? g.tabs.find((x) => x.badge && !x.quiet) ?? g.tabs[0]).id);
  };
  return (
    <div className="space-y-2">
      <Tabs plain value={open.id} onChange={pick} items={groups.map((g) => ({ id: g.id, label: g.label, icon: g.icon, badge: g.tabs.reduce((n, x) => n + (x.quiet ? 0 : x.badge ?? 0), 0) || undefined }))} />
      {open.tabs.length > 1 && (
        <div role="tablist" aria-label={open.label} data-parts className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
          {open.tabs.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === value} onClick={() => onChange(x.id)} ref={x.id === value ? (el) => { const row = el?.parentElement; if (el && row && row.scrollWidth > row.clientWidth) { const a = el.getBoundingClientRect(), b = row.getBoundingClientRect(); if (a.left < b.left) row.scrollLeft -= b.left - a.left + 24; else if (a.right > b.right) row.scrollLeft += a.right - b.right + 24; } } : undefined}
              className={`min-h-10 shrink-0 whitespace-nowrap rounded-full px-3 text-sm transition md:min-h-9 ${x.id === value ? "bg-slate-200 font-semibold text-slate-900" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
              {x.label}{!!x.badge && <span className={`ms-1.5 rounded-full px-1.5 text-[11px] font-semibold ${x.quiet ? "bg-slate-200 text-slate-600" : "bg-brand-700 text-white"}`}>{x.badge}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
