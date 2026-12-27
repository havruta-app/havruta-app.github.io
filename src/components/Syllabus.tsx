import { usePane } from "../workspace/pane";
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { STATUSES, readiness, topicsFrom, type SyllabusState, type TopicState, type TopicStatus } from "../notes/syllabus";
import type { PackLink } from "../share/payload";
import { SchemeLine } from "./SchemeLine";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const SyllabusScan = lazy(() => import("./SyllabusScan"));
const LinkList = lazy(() => import("../share/StarterCard").then((m) => ({ default: m.LinkList })));

const TONE: Record<TopicStatus, string> = { none: "bg-white text-slate-600 ring-1 ring-slate-300", started: "bg-amber-100 text-amber-900", reviewed: "bg-sky-50 text-sky-900", mastered: "bg-emerald-600 text-white" };
const ICON: Record<TopicStatus, string> = { none: "circle", started: "half", reviewed: "half", mastered: "dot" };
const empty: SyllabusState = { items: {}, custom: [] };
const toDateInput = (ms?: number) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : "");

/** Topics of the course with a status each and a readiness meter towards the exam. Stays on the device (and in backups). */
export function Syllabus({ courseId }: { courseId: string }) {
  const { t } = useTranslation();
  const key = `syllabus.${courseId}`;
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]) ?? [];
  const s = useLiveQuery(() => getKV<SyllabusState>(key, empty), [key]) ?? empty;
  const linksKey = `course.links.${courseId}`;
  const links = useLiveQuery(() => getKV<PackLink[]>(linksKey, []), [linksKey]) ?? [];
  const booksKey = `course.books.${courseId}`, books = useLiveQuery(() => getKV<string[]>(booksKey, []), [booksKey]) ?? [];
  const [examOnly, setExamOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [title, setTitle] = useState("");
  // "?scan=1" opens the scanner once; removed from the address after mounting, so a reload doesn't reopen it.
  const pane = usePane();
  const [scan, setScan] = useState(() => /[?&]scan=1/.test(pane.hash()));
  useEffect(() => { if (/&scan=1/.test(pane.hash())) pane.replace(pane.hash().replace("&scan=1", "")); }, []);
  const topics = topicsFrom(sections, s);
  const r = readiness(topics, s, { examOnly });

  const save = (next: SyllabusState) => setKV(key, { ...next, updatedAt: Date.now() });
  const setItem = (k: string, p: Partial<TopicState>) => save({ ...s, items: { ...s.items, [k]: { ...s.items[k], ...p, at: Date.now() } } });
  const bySection = new Map<string, typeof topics>();
  for (const tp of topics) {
    if (s.items[tp.key]?.hidden && !showHidden) continue;
    if (examOnly && !s.items[tp.key]?.exam) continue;
    bySection.set(tp.section, [...(bySection.get(tp.section) ?? []), tp]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><Button variant="subtle" onClick={() => setScan(true)}><AppIcon n="file" /> {t("scan.open")}</Button><SchemeLine courseId={courseId} /></div>
      {links.length > 0 && <div className="card rounded-2xl bg-white p-4"><h3 className="mb-2 text-sm font-semibold"><AppIcon n="link" /> {t("starter.links")}</h3><Suspense fallback={null}><LinkList links={links} onRemove={(u) => void setKV(linksKey, links.filter((l) => l.url !== u))} /></Suspense></div>}
      {books.length > 0 && <div className="card rounded-2xl bg-white p-4"><h3 className="mb-1 text-sm font-semibold"><AppIcon n="book" /> {t("syllabus.books")}</h3>
        <ul className="divide-y divide-slate-100 text-sm">{books.map((b) => <li key={b} className="flex items-center gap-2 py-1"><bdi className="min-w-0 flex-1 break-words">{b}</bdi><button type="button" onClick={() => void setKV(booksKey, books.filter((x) => x !== b))} aria-label={t("syllabus.removeBook", { title: b })} className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button></li>)}</ul></div>}
      {scan && <Suspense fallback={null}><SyllabusScan courseId={courseId} onClose={() => setScan(false)} /></Suspense>}
      <div className="card rounded-2xl bg-white p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative h-20 w-20 shrink-0" role="img" aria-label={t("syllabus.readyAria", { pct: r.pct })}>
            <svg viewBox="0 0 36 36" className="h-20 w-20 -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3.5" className="text-slate-100" /><circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(r.pct / 100) * 97.4} 97.4`} className={r.pct >= 80 ? "text-emerald-600" : r.pct >= 40 ? "text-brand-700" : "text-amber-700"} /></svg>
            <span className="absolute inset-0 grid place-items-center text-lg font-extrabold tabular-nums">{r.pct}%</span>
          </div>
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <p className="font-semibold">{t("syllabus.ready")}</p>
            <p className="text-xs text-slate-600">{t("syllabus.summary", { done: r.done, total: r.total })}{r.minutesLeft > 0 && <> · {t("syllabus.minutesLeft", { h: (r.minutesLeft / 60).toFixed(1).replace(/\.0$/, "") })}</>}</p>
            {r.daysLeft !== null && <p className={`text-xs font-medium ${r.daysLeft <= 7 ? "text-red-700" : "text-slate-700"}`}>{r.daysLeft >= 0 ? t("syllabus.daysLeft", { count: r.daysLeft }) : t("syllabus.examPassed")}</p>}
          </div>
          <label className="flex items-center gap-1.5 text-xs">{t("syllabus.examDate")}
            <Input type="date" value={toDateInput(s.examDate)} onChange={(e) => save({ ...s, examDate: e.target.value ? new Date(`${e.target.value}T09:00`).getTime() : undefined, examAt: Date.now() })} className="!w-40 !py-1" />
          </label>
        </div>
        {r.notReviewed.length > 0 && r.total > 0 && (
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-medium text-slate-700">{t("syllabus.notReviewed", { count: r.notReviewed.length })}</summary>
            <ul className="mt-1 flex flex-wrap gap-1.5">{r.notReviewed.slice(0, 40).map((tp) => <li key={tp.key} className="rounded-full bg-slate-100 px-2 py-0.5">{tp.title}</li>)}</ul>
          </details>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={examOnly} onChange={(e) => setExamOnly(e.target.checked)} /><AppIcon n="target" /> {t("syllabus.examOnly")}</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />{t("syllabus.showHidden")}</label>
        <span className="text-slate-500">{t("syllabus.legend")}</span>
        {STATUSES.map((st) => <span key={st} className={`rounded-full px-2 py-0.5 ${TONE[st]}`}><AppIcon n={ICON[st]} /> {t(`syllabus.status.${st}`)}</span>)}
      </div>

      {!topics.length && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("syllabus.empty")}</p>}
      {[...bySection].map(([sec, list]) => (
        <section key={sec || "-"} className="card rounded-2xl bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold">{sec || t("syllabus.mine")}</h3>
          <ul className="divide-y divide-slate-100">
            {list.map((tp) => {
              const st = s.items[tp.key] ?? {};
              const status = st.status ?? "none";
              return (
                <li key={tp.key} className={`flex flex-wrap items-center gap-2 py-1.5 text-sm ${st.hidden ? "opacity-50" : ""}`}>
                  <select value={status} onChange={(e) => setItem(tp.key, { status: e.target.value as TopicStatus })} aria-label={t("syllabus.statusOf", { title: tp.title })} className={`min-h-8 rounded-full border-0 px-2 py-0.5 text-xs ${TONE[status]}`}>
                    {STATUSES.map((x) => <option key={x} value={x}>{t(`syllabus.status.${x}`)}</option>)}
                  </select>
                  <span className="min-w-0 flex-1 truncate">{tp.title}</span>
                  <button type="button" onClick={() => setItem(tp.key, { exam: !st.exam })} aria-pressed={!!st.exam} title={t("syllabus.forExam")} className={`min-h-8 rounded-full px-2 text-xs ${st.exam ? "bg-red-100 text-red-800" : "opacity-50 grayscale ring-1 ring-slate-200"}`}><AppIcon n="target" /><span className="sr-only">{t("syllabus.forExam")}</span></button>
                  <label className="flex items-center gap-1 text-xs text-slate-500"><span className="sr-only">{t("syllabus.minutes")}</span>
                    <input type="number" min={0} max={600} step={10} defaultValue={st.minutes ?? ""} placeholder={t("syllabus.min")} onBlur={(e) => setItem(tp.key, { minutes: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })} aria-label={t("syllabus.minutesFor", { title: tp.title })} className="w-16 rounded-md border border-slate-300 bg-white px-1 py-0.5 text-center" />
                  </label>
                  {tp.custom
                    ? <button type="button" onClick={() => save({ ...s, custom: s.custom.filter((c) => `c:${c.id}` !== tp.key), gone: { ...s.gone, [tp.key.slice(2)]: Date.now() } })} className="text-xs text-red-700" aria-label={t("syllabus.remove", { title: tp.title })}><AppIcon n="x" /></button>
                    : <button type="button" onClick={() => setItem(tp.key, { hidden: !st.hidden })} className="text-xs text-slate-500 hover:underline">{st.hidden ? t("syllabus.unhide") : t("syllabus.hide")}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; void save({ ...s, custom: [...s.custom, { id: crypto.randomUUID(), title: title.trim().slice(0, 120) }] }); setTitle(""); }}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("syllabus.addPlaceholder")} aria-label={t("syllabus.add")} />
        <Button type="submit" className="whitespace-nowrap" disabled={!title.trim()}><AppIcon n="plus" /> {t("syllabus.add")}</Button>
      </form>
    </div>
  );
}
