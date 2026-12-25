import "../staff/styles";
import { AskButton } from "../chat/AskButton";
import { lazy, Suspense, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, type Account, type Course } from "../db/db";
import { isDemo } from "../demo/mode";
import {
  PIN_CATS, filterSubs, gradesCsv, leftForQuestion, mine, myQuestions, nextForQuestion, nextToGrade, progressByTa, rubricMax, shownTotal, sortSubs, stats, totalFor, type Filter, type PinCat, type SortBy, type Sub,
} from "../staff/grading";
import { DEFAULT_RUBRIC, loadSubs, readWs, updateWs, useWorkspace } from "../staff/workspace";
import { lastPage, watchGrading } from "../staff/session";
import { visibleRoutes } from "../workspace/pane";
import { MoreMenu } from "./MoreMenu";
import { downloadText } from "../lib/csv";
import { GradeDesk, questionName, type DeskView } from "./GradeDesk";
import { Alert, Button, Select } from "./ui";
import { toast } from "./fx";
import { RubricEditor } from "./RubricEditor";
import { Pill } from "./Tabs";
import { AppIcon } from "./ui/AppIcons";

const GradeImport = lazy(() => import("./GradeImport"));

export function StaffGrading({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const ws = useWorkspace(course.id);
  const assignments = useLiveQuery(() => db.assignments.where("courseId").equals(course.id).toArray(), [course.id]) ?? [];
  const [aid, setAid] = useState<string>("");
  const [importing, setImporting] = useState(false);
  const a = assignments.find((x) => x.id === aid) ?? assignments[0];
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [team, setTeam] = useState(false);
  const [view, setView] = useState<DeskView>(() => ({ full: visibleRoutes().length < 2, panel: true }));
  // Students' files, marks and AI suggestions live in memory only, until this course is left or the vault is locked.
  useEffect(() => watchGrading(course.id), [course.id]);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("todo");
  const [onlyMine, setOnlyMine] = useState(true);
  const [sortBy, setSortBy] = useState<SortBy | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [editRubric, setEditRubric] = useState(false);
  // Grading by question: question 1 for everyone, then question 2. null = by student.
  const [byQ, setByQ] = useState<string | null>(null);
  useEffect(() => { lastPage.on = byQ !== null; return () => { lastPage.on = false; }; }, [byQ]);

  useEffect(() => {
    if (!a) return;
    setSubs(null); setErr(""); setSel(null); setByQ(null);
    loadSubs(account, a).then((r) => { setSubs(r.subs); setTeam(r.team); }).catch((e: Error) => setErr(e.message === "NO_ACCOUNT" ? t("grading.noAccount") : /access|capab|permission|required/i.test(e.message) ? t("grading.noAccess") : t("grading.loadFailed")));
  }, [a?.id, account]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ws) return null;
  if (!assignments.length) return <Alert tone="info">{t("grading.noAssignments")}</Alert>;
  if (!a) return null;

  const rubric = ws.rubrics[a.id] ?? DEFAULT_RUBRIC;
  const grades = ws.grades[a.id] ?? {};
  const split = ws.splits[a.id] ?? { mode: "none" as const };
  const me = ws.me ?? ws.team[0]?.id ?? "me";
  const all = subs ?? [];
  const scope = onlyMine && (split.mode === "equal" || split.mode === "ranges") ? all.filter((s) => mine(split, s.userid, me, all)) : all;
  // Group assignments: members of a group next to each other by default.
  const order: SortBy = sortBy ?? (team ? "group" : "name");
  const list = sortSubs(filterSubs(scope, grades, rubric, filter), order);
  const current = all.find((s) => s.userid === sel) ?? null;
  const counts = Object.fromEntries((["todo", "graded", "late", "group", "recheck", "all"] as Filter[]).map((f) => [f, filterSubs(scope, grades, rubric, f).length])) as Record<Filter, number>;
  const prog = progressByTa(split, all, grades, rubric, ws.team.length ? ws.team.map((x) => x.id) : [me])[me] ?? { assigned: counts.todo + counts.graded, done: counts.graded };
  const totals = all.map((s) => shownTotal(s, grades[s.userid], rubric)).filter((x): x is number => x !== null);
  const fromMoodle = all.filter((s) => typeof s.moodleGrade === "number").length;
  const st = stats(totals);

  const open = (userid: number) => {
    setSel(userid);
    void updateWs(course.id, (w) => { w.last[a.id] = userid; });
    if (sel === null) setTimeout(() => document.getElementById("grade-pane")?.scrollIntoView({ block: "start" }), 50);
  };
  // The arrows follow the list on screen; a student just graded keeps the place in it.
  const nav = sortSubs(scope.filter((s) => s.userid === sel || list.includes(s)), order);
  const editable = myQuestions(split, rubric, me);
  const q = editable.find((x) => x.id === byQ);
  const work = team ? sortSubs(scope, order) : scope;
  /** Read again: a number typed a moment ago is already saved, but may not be on this screen yet. */
  const fresh = async () => (await readWs(course.id)).grades[a.id] ?? {};
  /** The next submission without points for this question; when there is none, the next question that still has some. */
  const nextQ = async (from?: number) => {
    if (!q) return;
    const grades = await fresh();
    const n = nextForQuestion(work, grades, q.id, from);
    if (n) return open(n.userid);
    const at = editable.indexOf(q), then = [...editable.slice(at + 1), ...editable.slice(0, at)].find((x) => leftForQuestion(work, grades, x.id));
    if (!then) return toast(t("grading.allDone"));
    toast(t("grading.nextQuestion", { done: questionName(q, t), next: questionName(then, t) })); lastPage.n = 1; setByQ(then.id); open(nextForQuestion(work, grades, then.id)!.userid);
  };
  const cont = () => { if (q) return nextQ(ws.last[a.id]); const n = nextToGrade(scope, grades, rubric, ws.last[a.id]); if (n) open(n.userid); else toast(t("grading.allDone")); };
  const labels = Object.fromEntries(PIN_CATS.map((c) => [c, t(`grading.cat.${c}`)])) as Record<PinCat, string>;

  function exportCsv() {
    const csv = gradesCsv(all, grades, rubric, { name: t("grading.csv.name"), group: t("grading.csv.group"), status: t("grading.csv.status"), total: t("grading.csv.total"), comment: t("grading.csv.comment") }, labels);
    downloadText(`${course.shortname || "course"}-${a!.name}.csv`.replace(/[\\/:*?"<>|]+/g, "_"), csv);
  }

  if (current) return (
    <div data-tour="staff-grading">
      <GradeDesk key={`${a.id}-${current.userid}`} course={course} account={account} a={a} sub={current} all={all} nav={nav.length ? nav : [current]} team={team} grade={grades[current.userid]} grades={grades} rubric={rubric}
        snippets={ws.snippets?.[a.id] ?? ws.snippets?.course} editable={editable.map((x) => x.id)} byQ={q} left={q ? leftForQuestion(work, grades, q.id) : 0} questions={editable} setByQ={setByQ} me={ws.team.find((x) => x.id === me)?.name} labels={labels} view={view} setView={setView}
        onOpen={open} onBack={() => setSel(null)} onNext={async () => { if (q) return nextQ(current.userid); const n = nextToGrade(scope, await fresh(), rubric, current.userid); if (n) open(n.userid); else toast(t("grading.allDone")); }} />
    </div>
  );
  return (
    <div className="space-y-3" data-tour="staff-grading">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 basis-full text-xs text-slate-600 sm:flex-1 sm:basis-0">{t("grading.assignment")}
          <Select value={a.id} onChange={(e) => setAid(e.target.value)} className="mt-0.5">{assignments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </label>
        <Button variant="subtle" onClick={() => setEditRubric((v) => !v)} aria-expanded={editRubric}><AppIcon n="copy" /> {t("grading.rubric")} ({rubricMax(rubric)})</Button>
        <AskButton place="staff" courseId={course.id} />
        {all.length > 0 && <MoreMenu items={[
          { icon: "download", label: t("grading.exportCsv"), onClick: exportCsv },
          { icon: "upload", label: t("gimport.button"), onClick: () => setImporting((v) => !v) },
        ]} />}
      </div>
      {importing && <Suspense fallback={null}><GradeImport subs={all} rubric={rubric} max={rubricMax(rubric)} grades={grades} by={me}
        onClose={() => setImporting(false)}
        onApply={(next, count) => { void updateWs(course.id, (w) => { w.grades[a.id] = next; }); setImporting(false); toast(t("gimport.done", { count })); }} /></Suspense>}
      {editRubric && <div className="rounded-2xl bg-slate-50 p-3"><RubricEditor rubric={rubric} onChange={(r) => void updateWs(course.id, (w) => { w.rubrics[a.id] = r; })} /></div>}
      {err && <Alert tone="error">{err}</Alert>}
      {isDemo() && <p className="text-xs text-slate-500"><AppIcon n="flask" /> {t("grading.demoNote")}</p>}

      {subs === null && !err ? <div className="h-40 animate-pulse rounded-2xl bg-slate-100" /> : subs && (
        <>
          <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200" aria-label={t("grading.hub")}>
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-semibold"><AppIcon n="target" /> {t("grading.hub")}</h3>
              <span className="text-sm text-slate-600">{t("grading.progress", { done: prog.done, total: prog.assigned })}</span>
              {st && <span className="text-xs text-slate-500">{t("grading.statsLine", { mean: st.mean, median: st.median, n: st.n })}</span>}
              {fromMoodle > 0 && <span className="text-xs text-slate-500" title={t("grading.moodleGradesHint")}><AppIcon n="cap" /> {t("grading.moodleGrades", { count: fromMoodle })}</span>}
              <Button className="ms-auto" onClick={cont}><AppIcon n="play" /> {t("grading.continue")}</Button>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={t("grading.progress", { done: prog.done, total: prog.assigned })} aria-valuemin={0} aria-valuemax={prog.assigned} aria-valuenow={prog.done}>
              <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${prog.assigned ? (prog.done / prog.assigned) * 100 : 0}%` }} />
            </div>
            {editable.length > 1 && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <div className="seg" role="group" aria-label={t("grading.way")}>
                <Pill at={!!q} />
                {[false, true].map((on) => <button key={String(on)} type="button" aria-pressed={!!q === on} onClick={() => setByQ(on ? (editable.find((x) => leftForQuestion(work, grades, x.id)) ?? editable[0]).id : null)} className={`relative min-h-9 rounded-xl px-3 text-xs font-medium ${!!q === on ? "text-slate-900" : "text-slate-600"}`}>{t(on ? "grading.byQuestion" : "grading.byStudent")}</button>)}
              </div>
              {q && <Select value={q.id} onChange={(e) => setByQ(e.target.value)} aria-label={t("grading.byQuestion")} className="!w-auto">{editable.map((x) => <option key={x.id} value={x.id}>{t("grading.questionLeft", { q: questionName(x, t), n: leftForQuestion(work, grades, x.id) })}</option>)}</Select>}
            </div>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("grading.filters")}>
              {(["todo", "graded", "late", "group", "recheck", "all"] as Filter[]).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full px-2.5 py-0.5 text-xs ${filter === f ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{t(`grading.f.${f}`)} · {counts[f]}</button>
              ))}
              <label className="ms-auto flex items-center gap-1 text-xs text-slate-600">{t("grading.sortBy")}
                <Select value={order} onChange={(e) => setSortBy(e.target.value as SortBy)} className="!w-auto !py-0.5 text-xs">
                  {(["group", "name", "submitted"] as SortBy[]).map((x) => <option key={x} value={x}>{t(`grading.sort.${x}`)}</option>)}
                </Select>
              </label>
              {(split.mode === "equal" || split.mode === "ranges") && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />{t("grading.onlyMine")}</label>}
              {split.mode === "questions" && <span className="ms-auto text-xs text-slate-500">{t("grading.myQuestions", { list: myQuestions(split, rubric, me).map((q) => q.label).join(", ") || "—" })}</span>}
            </div>
          </section>

          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("grading.list")}>
            {list.map((s) => {
              const local = totalFor(grades[s.userid], rubric), tot = shownTotal(s, grades[s.userid], rubric);
              return (
                <li key={s.userid} className="min-w-0">
                  <button type="button" onClick={() => open(s.userid)} className={`flex w-full items-center gap-2 rounded-xl bg-white px-3 py-2 text-start text-sm ring-1 hover:bg-slate-50 ${ws.last[a.id] === s.userid ? "ring-brand-500" : "ring-slate-200"}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name}</span>
                      <span className="block truncate text-[11px] text-slate-500">{s.groupName ? <><AppIcon n="users" /> {s.groupName} ·{" "}</> : ""}{t(`grading.st.${s.status}`)}{s.late ? <>{" "}· <AppIcon n="alarm" /> {t("grading.late")}</> : ""}{grades[s.userid]?.recheck ? <>{" "}· <AppIcon n="refresh" /></> : ""}</span>
                    </span>
                    {tot !== null && <span title={local === null ? t("grading.moodleGradesHint") : undefined} className={`rounded-full px-2 text-xs font-semibold ${local === null ? "pill-info" : "pill-ok"}`}>{local === null ? <><AppIcon n="cap" />{" "}</> : ""}<bdi dir="ltr">{tot}</bdi></span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {!list.length && <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">{filter === "todo" ? <><AppIcon n="party" /> {t("grading.nothingLeft")}</> : t("grading.emptyFilter")}</p>}
        </>
      )}
    </div>
  );
}
