/** Past exams found in the course's own Moodle files, grouped by year and exam date, each with its solution. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { findPastExams, pairExams, type FoundExam } from "../moodle/pastExams";
import { syncCourseContents } from "../moodle/sync";
import { openHere } from "./Materials";
import { searchTexts } from "../search/fuzzy";
import { toast } from "./fx";
import { Input } from "./ui";
import { errMsg } from "./ui";
import { AppIcon, type IconName } from "./ui/AppIcons";

type Filter = "all" | "paired" | "missing" | "todo" | "done";
/** done: exams the student marked as solved (by exam key: year, sitting, semester). */
interface Marks { hide: string[]; pin: string[]; done?: string[] }

export default function PastExams({ courseId }: { courseId: string }) {
  const { t } = useTranslation();
  const key = `exams.marks.${courseId}`;
  const sections = useLiveQuery(() => db.sections.where("courseId").equals(courseId).toArray(), [courseId]);
  const marks = useLiveQuery(() => getKV<Marks>(key, { hide: [], pin: [] }), [key]) ?? { hide: [], pin: [] };
  const [filter, setFilter] = useState<Filter>("all");
  const [year, setYear] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const found = useMemo(() => findPastExams(sections ?? []), [sections]);
  const visible = found.filter((f) => !marks.hide.includes(f.id));
  const hidden = found.filter((f) => marks.hide.includes(f.id));
  const exams = visible.filter((f) => f.type !== "solution").length, sols = visible.filter((f) => f.type !== "exam").length;
  const save = (m: Marks) => void setKV(key, m);
  // Shown at once on click; the stored list catches up a moment later.
  const [doneNow, setDoneNow] = useState<string[] | null>(null);
  const done = doneNow ?? marks.done ?? [];
  const toggleDone = (k: string) => { const next = done.includes(k) ? done.filter((x) => x !== k) : [...done, k]; setDoneNow(next); save({ ...marks, done: next }); };
  const toggle = (list: "hide" | "pin", id: string) => save({ ...marks, [list]: marks[list].includes(id) ? marks[list].filter((x) => x !== id) : [...marks[list], id] });

  const ql = q.trim().toLowerCase();
  const groups = pairExams(searchTexts(ql, visible, (f) => [[`${f.fileName.replace(/[._-]+/g, " ")} ${f.moduleName}`, 3], [f.sourceSection ?? "", 1]]).list)
    .filter((g) => (year === null || g.year === year) && (
      filter === "all" ? true
        : filter === "todo" ? !done.includes(g.key)
        : filter === "done" ? done.includes(g.key)
        : filter === "paired" ? !!(g.exam && g.solution) || g.exam?.type === "both"
        : !g.solution && g.exam?.type !== "both"));
  const allGroups = pairExams(visible);
  const doneCount = allGroups.filter((g) => done.includes(g.key)).length;
  const pinned = groups.filter((g) => [g.exam, g.solution, ...g.extras].some((f) => f && marks.pin.includes(f.id)));
  const rest = groups.filter((g) => !pinned.includes(g));
  const years = [...new Set(visible.map((f) => f.year).filter((y): y is number => !!y))].sort((a, b) => b - a);
  const byYear = new Map<string, typeof rest>();
  for (const g of rest) { const k = g.year ? String(g.year) : "?"; byYear.set(k, [...(byYear.get(k) ?? []), g]); }

  async function rescan() {
    setBusy(true);
    try {
      await syncCourseContents(courseId);
      const fresh = findPastExams(await db.sections.where("courseId").equals(courseId).toArray()).filter((f) => !marks.hide.includes(f.id));
      toast(t("pexams.found", { exams: fresh.filter((f) => f.type !== "solution").length, sols: fresh.filter((f) => f.type !== "exam").length }));
    } catch (e) { toast(errMsg(e)); } finally { setBusy(false); }
  }

  const FileBtn = ({ f, icon, label, tone }: { f: FoundExam; icon: IconName; label: string; tone: string }) => (
    <span className="inline-flex min-w-0 max-w-full items-center gap-0.5">
      <button type="button" onClick={() => openHere(courseId, { fileurl: f.fileUrl, filename: f.fileName })} title={f.fileName}
        className={`min-h-9 min-w-0 truncate rounded-lg px-2.5 text-sm font-medium ${tone}`}><AppIcon n={icon} /> {label}</button>
      <button type="button" onClick={() => toggle("pin", f.id)} aria-pressed={marks.pin.includes(f.id)} title={t("pexams.pin")} aria-label={`${t("pexams.pin")}: ${f.fileName}`}
        className={`h-8 w-7 shrink-0 rounded-md text-xs ${marks.pin.includes(f.id) ? "" : "opacity-40 hover:opacity-100"}`}><AppIcon n="pin" /></button>
      <button type="button" onClick={() => { toggle("hide", f.id); toast(t("pexams.hidden"), 3500, { label: t("dnd.undo"), run: () => save(marks) }); }} title={t("pexams.notExam")} aria-label={`${t("pexams.notExam")}: ${f.fileName}`}
        className="h-8 w-7 shrink-0 rounded-md text-xs opacity-40 hover:opacity-100"><AppIcon n="ban" /></button>
    </span>
  );
  const moedLabel = (g: (typeof groups)[number]) => [t(`pexams.moed.${g.moed}`), g.semester && t(`pexams.sem.${g.semester}`)].filter(Boolean).join(" · ");
  const Row = ({ g }: { g: (typeof groups)[number] }) => {
    const isDone = done.includes(g.key);
    return (
    <li className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-2 py-2 ${isDone ? "bg-emerald-50" : "hover:bg-slate-50"}`}>
      <label className="flex w-full cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700 sm:w-32 sm:shrink-0">
        <input type="checkbox" checked={isDone} onChange={() => toggleDone(g.key)} className="h-4 w-4 accent-emerald-600" aria-label={`${t("pexams.markDone")}: ${g.year ?? ""} ${moedLabel(g)}`} />
        <span className={isDone ? "text-emerald-800" : ""}>{moedLabel(g)}</span>
        {isDone && <span className="text-xs font-medium text-emerald-700"><AppIcon n="check" /> {t("pexams.didIt")}</span>}
      </label>
      {g.exam && <FileBtn f={g.exam} icon="file" label={t(g.exam.type === "both" ? "pexams.examWithSol" : "pexams.exam")} tone="bg-brand-50 text-brand-800 hover:bg-brand-100" />}
      {g.solution ? <FileBtn f={g.solution} icon="checkCircle" label={t("pexams.solution")} tone="pill-ok hover:opacity-90" />
        : g.exam?.type !== "both" && <span className="text-xs text-slate-400">{t("pexams.noSolution")}</span>}
      {g.extras.map((f) => <FileBtn key={f.id} f={f} icon="clip" label={t(f.type === "solution" ? "pexams.solution" : "pexams.exam")} tone="bg-slate-100 text-slate-700 hover:bg-slate-200" />)}
    </li>
    );
  };

  if (!sections) return null;
  return (
    <section data-tour="exams" className="space-y-3 card rounded-2xl bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-slate-900"><AppIcon n="history" /> {t("pexams.title")}</h2>
          <p className="text-xs text-slate-500">{found.length ? t("pexams.found", { exams, sols }) : t("pexams.none")}</p>
          {allGroups.length > 0 && (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-600">
              <span>{t("pexams.progress", { done: doneCount, total: allGroups.length })}</span>
              <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100" aria-hidden><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(doneCount / allGroups.length) * 100}%` }} /></span>
            </div>
          )}
        </div>
        <button type="button" onClick={() => void rescan()} disabled={busy} className="min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60">
          <span aria-hidden className={busy ? "inline-block animate-spin" : ""}><AppIcon n="refresh" /></span> {t("pexams.rescan")}
        </button>
      </div>
      {found.length > 0 && <>
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "todo", "done", "paired", "missing"] as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`min-h-8 rounded-full px-3 text-xs font-medium ${filter === f ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{t(`pexams.filter.${f}`)}</button>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden />
          {years.map((y) => (
            <button key={y} type="button" aria-pressed={year === y} onClick={() => setYear(year === y ? null : y)}
              className={`min-h-8 rounded-full px-2.5 text-xs tabular-nums ${year === y ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{y}</button>
          ))}
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("pexams.search")} aria-label={t("pexams.search")} dir="auto" className="!min-h-10 text-sm" />
        {pinned.length > 0 && <div><h3 className="mb-1 text-xs font-semibold text-slate-500"><AppIcon n="pin" /> {t("pexams.pinned")}</h3><ul>{pinned.map((g) => <Row key={g.key} g={g} />)}</ul></div>}
        {[...byYear].map(([y, gs]) => (
          <div key={y}>
            <h3 className="mb-1 border-b border-slate-100 pb-1 text-sm font-bold tabular-nums text-slate-800">{y === "?" ? t("pexams.noYear") : y}</h3>
            <ul>{gs.map((g) => <Row key={g.key} g={g} />)}</ul>
          </div>
        ))}
        {!groups.length && <p className="py-3 text-center text-sm text-slate-400">{t("pexams.noMatch")}</p>}
      </>}
      {hidden.length > 0 && (
        <div className="text-xs">
          <button type="button" onClick={() => setShowHidden(!showHidden)} className="font-medium text-slate-500 hover:text-brand-700">{showHidden ? t("pexams.hideHidden") : t("pexams.showHidden", { count: hidden.length })}</button>
          {showHidden && <ul className="mt-1 space-y-1">{hidden.map((f) => (
            <li key={f.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-slate-500" dir="auto">{f.fileName}</span>
              <button type="button" onClick={() => toggle("hide", f.id)} className="shrink-0 font-medium text-brand-700">{t("pexams.restore")}</button></li>
          ))}</ul>}
        </div>
      )}
      <p className="text-[11px] text-slate-400">{t("pexams.note")}</p>
    </section>
  );
}
