import "../staff/styles";
import { useFocusTrap } from "./useFocusTrap";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
const GradeImport = lazy(() => import("./GradeImport"));
const SubmissionViewer = lazy(() => import("../staff/SubmissionViewer"));
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, type Account, type Course } from "../db/db";
import { isDemo } from "../demo/mode";
import {
  PIN_CATS, asOverride, applyToGroup, emptyGrade, feedbackText, filterSubs, gradesCsv, mine, myQuestions, nextToGrade,
  parseAiPins, progressByTa, rubricMax, shownTotal, sortSubs, stats, totalFor, type Filter, type Grade, type Pin, type PinCat, type SortBy, type Sub,
} from "../staff/grading";
import { DEFAULT_RUBRIC, loadOneSubmission, loadSubs, updateWs, useWorkspace } from "../staff/workspace";
import { kindByName } from "../staff/submissionFormats";
import { submissionCache } from "../staff/submissionLoader";
import { scrubPII } from "../staff/pii";
import { downloadText } from "../lib/csv";
import { Alert, Button, Input, Select, Textarea } from "./ui";
import { toast } from "./fx";
import { SafeHtml, htmlText } from "./SafeHtml";
import { RubricEditor } from "./RubricEditor";
import { AppIcon } from "./ui/AppIcons";

const CAT_ICON: Record<PinCat, string> = { error: "xCircle", good: "checkCircle", question: "help", note: "clipboard" };
const CAT_CLS: Record<PinCat, string> = { error: "pill-urgent", good: "pill-ok", question: "pill-warn", note: "pill-quiet" };
const pid = () => Math.random().toString(36).slice(2, 9);

export function StaffGrading({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const ws = useWorkspace(course.id);
  const assignments = useLiveQuery(() => db.assignments.where("courseId").equals(course.id).toArray(), [course.id]) ?? [];
  const [aid, setAid] = useState<string>("");
  const [importing, setImporting] = useState(false);
  const a = assignments.find((x) => x.id === aid) ?? assignments[0];
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [team, setTeam] = useState(false);
  // Students' files live in memory only while this course's grading screen is open.
  useEffect(() => () => submissionCache.clear(), [course.id]);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("todo");
  const [onlyMine, setOnlyMine] = useState(true);
  const [sortBy, setSortBy] = useState<SortBy | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [editRubric, setEditRubric] = useState(false);

  useEffect(() => {
    if (!a) return;
    setSubs(null); setErr(""); setSel(null);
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
    // On narrow screens the workspace is below the list: bring it into view.
    if (!matchMedia("(min-width: 1024px)").matches) setTimeout(() => document.getElementById("grade-pane")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const cont = () => { const n = nextToGrade(scope, grades, rubric, ws.last[a.id]); if (n) open(n.userid); else toast(t("grading.allDone")); };
  const labels = Object.fromEntries(PIN_CATS.map((c) => [c, t(`grading.cat.${c}`)])) as Record<PinCat, string>;

  function exportCsv() {
    const csv = gradesCsv(all, grades, rubric, { name: t("grading.csv.name"), group: t("grading.csv.group"), status: t("grading.csv.status"), total: t("grading.csv.total"), comment: t("grading.csv.comment") }, labels);
    downloadText(`${course.shortname || "course"}-${a!.name}.csv`.replace(/[\\/:*?"<>|]+/g, "_"), csv);
  }

  return (
    <div className="space-y-3" data-tour="staff-grading">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-xs text-slate-600">{t("grading.assignment")}
          <Select value={a.id} onChange={(e) => setAid(e.target.value)} className="mt-0.5">{assignments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </label>
        <Button variant="subtle" onClick={() => setEditRubric((v) => !v)} aria-expanded={editRubric}><AppIcon n="copy" /> {t("grading.rubric")} ({rubricMax(rubric)})</Button>
        <Button variant="subtle" onClick={exportCsv} disabled={!all.length}><AppIcon n="download" /> CSV</Button>
        <Button variant="subtle" onClick={() => setImporting((v) => !v)} aria-expanded={importing} disabled={!all.length}><AppIcon n="upload" /> {t("gimport.button")}</Button>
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
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={prog.assigned} aria-valuenow={prog.done}>
              <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${prog.assigned ? (prog.done / prog.assigned) * 100 : 0}%` }} />
            </div>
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

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
            <ul className="max-h-[70vh] min-w-0 space-y-1 overflow-y-auto" aria-label={t("grading.list")}>
              {list.map((s, i) => {
                const local = totalFor(grades[s.userid], rubric);
                const tot = shownTotal(s, grades[s.userid], rubric);
                const groupStart = order === "group" && s.groupId && s.groupId !== list[i - 1]?.groupId;
                return (
                  <li key={s.userid}>
                    {groupStart && <p className="mt-2 px-1 text-xs font-semibold text-slate-500"><AppIcon n="users" /> {s.groupName ?? s.groupId}</p>}
                    <button type="button" onClick={() => open(s.userid)} aria-current={s.userid === sel ? "true" : undefined}
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm ${s.userid === sel ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{s.name}</span>
                        <span className={`block truncate text-[11px] ${s.userid === sel ? "text-white/80" : "text-slate-500"}`}>{s.groupName ? <><AppIcon n="users" /> {s.groupName} ·{" "}</> : ""}{t(`grading.st.${s.status}`)}{s.late ? <>{" "}· <AppIcon n="alarm" /> {t("grading.late")}</> : ""}{grades[s.userid]?.recheck ? <>{" "}· <AppIcon n="refresh" /></> : ""}</span>
                      </span>
                      {tot !== null && <span title={local === null ? t("grading.moodleGradesHint") : undefined} className={`rounded-full px-2 text-xs font-semibold ${s.userid === sel ? "bg-white/20" : local === null ? "pill-info" : "pill-ok"}`}>{local === null ? <><AppIcon n="cap" />{" "}</> : ""}<bdi dir="ltr">{tot}</bdi></span>}
                    </button>
                  </li>
                );
              })}
              {!list.length && <li className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">{filter === "todo" ? <><AppIcon n="party" /> {t("grading.nothingLeft")}</> : t("grading.emptyFilter")}</li>}
            </ul>
            {current ? (
              <GradePane key={`${a.id}-${current.userid}`} courseId={course.id} account={account} assignId={a.assignId} cmid={a.cmid} aKey={a.id} sub={current} all={all} team={team}
                grade={grades[current.userid]} rubric={rubric} editable={myQuestions(split, rubric, me).map((q) => q.id)} me={ws.team.find((x) => x.id === me)?.name}
                onNext={() => { const n = nextToGrade(scope, grades, rubric, current.userid); if (n) open(n.userid); else toast(t("grading.allDone")); }} labels={labels} />
            ) : <p className="hidden rounded-2xl bg-slate-50 p-8 text-center text-sm text-slate-500 lg:block">{t("grading.pick")}</p>}
          </div>
        </>
      )}
    </div>
  );
}

function GradePane({ courseId, account, assignId, cmid, aKey, sub, all, team, grade, rubric, editable, me, onNext, labels }: {
  courseId: string; account?: Account; assignId: number; cmid?: number; aKey: string; sub: Sub; all: Sub[]; team: boolean; grade?: Grade; rubric: typeof DEFAULT_RUBRIC;
  editable: string[]; me?: string; onNext: () => void; labels: Record<PinCat, string>;
}) {
  const { t } = useTranslation();
  const g = grade ?? emptyGrade();
  const [comment, setComment] = useState(g.comment);
  const [note, setNote] = useState(g.staffNote ?? "");
  const [toGroup, setToGroup] = useState(team && !!sub.groupId && !g.override);
  const [sel, setSel] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [ai, setAi] = useState<"idle" | "ask" | "busy">("idle");
  const confirmBox = useRef<HTMLDivElement>(null), aiBox = useRef<HTMLDivElement>(null);
  const closeConfirm = useMemo(() => () => setConfirm(false), []), closeAi = useMemo(() => () => setAi("idle"), []);
  useFocusTrap(confirmBox, confirm, closeConfirm);
  useFocusTrap(aiBox, ai === "ask", closeAi);
  const box = useRef<HTMLDivElement>(null), fileBox = useRef<HTMLDivElement>(null);
  // Some Moodle versions leave files out of the full list: then ask for this one submission.
  const [extra, setExtra] = useState<{ text?: string; files: { name: string; url: string }[] } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (isDemo() || !account || sub.status === "new" || sub.text || sub.files?.length) return;
    setFetching(true);
    loadOneSubmission(account, assignId, sub).then(setExtra).catch(() => setExtra({ files: [] })).finally(() => setFetching(false));
  }, [account, assignId, sub]);
  const text = sub.text ?? extra?.text;
  const files = sub.files?.length ? sub.files : extra?.files ?? [];
  const shownFile = files.find((f) => f.url === preview);
  const graderUrl = account && cmid ? `${account.siteUrl.replace(/\/$/, "")}/mod/assign/view.php?id=${cmid}&action=grader&userid=${sub.userid}` : "";
  const members = useMemo(() => (sub.groupId ? all.filter((s) => s.groupId === sub.groupId).map((s) => s.userid) : [sub.userid]), [all, sub]);
  const total = totalFor(g, rubric);

  const save = (fn: (g: Grade) => Grade) => updateWs(courseId, (w) => {
    const cur = w.grades[aKey]?.[sub.userid] ?? emptyGrade();
    let next: Grade = { ...fn(cur), by: me, at: Date.now() };
    const byUser = { ...(w.grades[aKey] ?? {}) };
    if (toGroup && sub.groupId) Object.assign(byUser, applyToGroup(byUser, members, { ...next, override: false }, `g${sub.groupId}`));
    else { next = cur.fromGroup ? asOverride(next) : next; byUser[sub.userid] = next; }
    w.grades[aKey] = byUser;
  });

  // Debounced text fields.
  useEffect(() => { if (comment === g.comment) return; const h = setTimeout(() => void save((x) => ({ ...x, comment })), 400); return () => clearTimeout(h); }, [comment]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (note === (g.staffNote ?? "")) return; const h = setTimeout(() => void updateWs(courseId, (w) => { const c = w.grades[aKey]?.[sub.userid] ?? emptyGrade(); w.grades[aKey] = { ...(w.grades[aKey] ?? {}), [sub.userid]: { ...c, staffNote: note } }; }), 400); return () => clearTimeout(h); }, [note]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight pinned quotes in the submission (CSS Custom Highlight API where supported; nothing else changes).
  useEffect(() => {
    const reg = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!reg || !H || !box.current) return;
    const byCat: Record<string, Range[]> = {};
    const walker = document.createTreeWalker(box.current, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = []; let n: Node | null;
    while ((n = walker.nextNode())) nodes.push(n as Text);
    for (const p of g.pins) {
      if (!p.quote) continue;
      for (const tn of nodes) { const i = tn.data.indexOf(p.quote); if (i >= 0) { const r = new Range(); r.setStart(tn, i); r.setEnd(tn, i + p.quote.length); (byCat[p.cat] ??= []).push(r); break; } }
    }
    for (const c of PIN_CATS) { if (byCat[c]) reg.set(`pin-${c}`, new H(...byCat[c])); else reg.delete(`pin-${c}`); }
    return () => { for (const c of PIN_CATS) reg.delete(`pin-${c}`); };
  }, [g.pins, text]);

  function onSelect() {
    const s = getSelection();
    const txt = s && !s.isCollapsed && [box, fileBox].some((b) => b.current?.contains(s.anchorNode)) ? s.toString().trim() : "";
    setSel(txt.slice(0, 300));
  }
  const addPin = (cat: PinCat) => { const p: Pin = { id: pid(), cat, quote: sel || undefined, comment: "" }; void save((x) => ({ ...x, pins: [...x.pins, p] })); setSel(""); getSelection()?.removeAllRanges(); };
  const setPin = (id: string, patch: Partial<Pin>) => save((x) => ({ ...x, pins: x.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const delPin = (id: string) => save((x) => ({ ...x, pins: x.pins.filter((p) => p.id !== id) }));

  async function runAi() {
    setAi("busy");
    const plain = htmlText(text ?? "");
    try {
      let reply = "";
      if (isDemo()) {
        await new Promise((r) => setTimeout(r, 700));
        reply = JSON.stringify([
          ...(plain.includes("i <= n") ? [{ cat: "error", quote: "i <= n", comment: t("grading.demoAi.offByOne") }] : []),
          ...(plain.includes("O(n log n)") ? [{ cat: "error", quote: "O(n log n)", comment: t("grading.demoAi.complexity") }] : []),
          ...(plain.includes("n == 0") ? [{ cat: "question", quote: "n == 0", comment: t("grading.demoAi.base") }] : []),
          { cat: "good", comment: t("grading.demoAi.good") },
        ]);
      } else {
        const names = all.map((s) => s.name);
        const clean = scrubPII(plain, names).text;
        const { streamCompletion } = await import("../llm/client");
        await streamCompletion({
          system: "You help a university teaching assistant review a student submission. Reply ONLY with a JSON array of at most 8 items: {\"cat\": \"error\"|\"good\"|\"question\"|\"note\", \"quote\": exact short text copied from the submission or omitted, \"comment\": one short sentence in the submission's language}. Never give a grade.",
          prompt: `Rubric: ${rubric.questions.map((q) => `${q.label} (${q.max})`).join(", ")}\nKnown deductions: ${rubric.deductions.map((d) => d.label).join("; ") || "none"}\n\nSubmission:\n${clean.slice(0, 20000)}`,
          onText: (d) => { reply += d; },
        });
      }
      const pins = parseAiPins(reply, plain);
      await save((x) => ({ ...x, pins: [...x.pins.filter((p) => !p.draft), ...pins] }));
      toast(pins.length ? t("grading.aiDone", { n: pins.length }) : t("grading.aiNone"));
    } catch (e) {
      toast((e as { code?: string }).code === "NO_KEY" ? t("grading.aiNoKey") : t("grading.aiFailed"), 4000);
    } finally { setAi("idle"); }
  }

  async function toMoodle() {
    setConfirm(false);
    if (total === null) return;
    const fb = feedbackText({ ...g, comment }, rubric, labels).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
    try {
      if (!isDemo()) {
        const { clientFor } = await import("../moodle/sync");
        const c = await clientFor(account!);
        await c.saveGrade(assignId, sub.userid, total, fb, toGroup && !!sub.groupId);
      }
      await save((x) => ({ ...x, savedToMoodle: Date.now() }));
      toast(isDemo() ? t("grading.savedDemo") : t("grading.saved"), 3500);
    } catch (e) { toast(`${t("grading.saveFailed")} ${(e as Error).message}`.trim(), 5000); }
  }

  const drafts = g.pins.filter((p) => p.draft);
  return (
    <section id="grade-pane" className="min-w-0 scroll-mt-20 space-y-3" aria-label={sub.name}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-lg font-bold">{sub.name}</h3>
        {sub.groupName && <span className="pill pill-quiet"><AppIcon n="users" /> {sub.groupName}</span>}
        {sub.late && <span className="pill pill-warn"><AppIcon n="alarm" /> {t("grading.late")}</span>}
        {g.fromGroup && !g.override && <span className="pill pill-quiet">{t("grading.fromGroup")}</span>}
        {g.override && <span className="pill pill-warn">{t("grading.overridden")}</span>}
        {typeof sub.moodleGrade === "number" && <span className="pill pill-info" title={t("grading.moodleGradesHint")}><AppIcon n="cap" /> {t("grading.inMoodle")}: <bdi dir="ltr">{sub.moodleGrade}</bdi></span>}
        <Button variant="subtle" onClick={onNext}>{t("grading.next")} <AppIcon n="play" /></Button>
      </div>

      <div className="rounded-2xl bg-white ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-3 py-1.5 text-xs" role="toolbar" aria-label={t("grading.pinBar")}>
          <span className="text-slate-500">{sel ? t("grading.pinSelected") : t("grading.pinHint")}</span>
          {PIN_CATS.map((c) => <button key={c} type="button" onClick={() => addPin(c)} className={`pill ${CAT_CLS[c]} hover:opacity-80`}><AppIcon n={CAT_ICON[c]} /> {labels[c]}</button>)}
          <button type="button" onClick={() => setAi("ask")} disabled={ai === "busy" || !text} className="ms-auto rounded-lg px-2 py-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40">{ai === "busy" ? t("grading.aiBusy") : <><AppIcon n="sparkles" /> {t("grading.aiSuggest")}</>}</button>
        </div>
        {files.length > 0 && (
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="mb-1.5 text-xs font-semibold text-slate-600"><AppIcon n="clip" /> {t("grading.files", { count: files.length })}</p>
            <ul className="space-y-1">
              {files.map((f) => {
                const icon = { pdf: "file", image: "image", text: "file", markdown: "file", notebook: "notebook", zip: "archive", docx: "book", other: "clip" }[kindByName(f.name)];
                return (
                  <li key={f.url} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate" dir="auto"><AppIcon n={icon} /> {f.name}</span>
                    <button type="button" onClick={() => setPreview(preview === f.url ? null : f.url)} className="min-h-8 rounded-lg bg-brand-700 px-3 py-0.5 text-xs font-medium text-white hover:bg-brand-800" aria-expanded={preview === f.url}>{preview === f.url ? t("grading.hidePreview") : t("grading.preview")}</button>
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-1 text-xs text-brand-700 hover:bg-brand-50">{t("grading.openFile")}</a>
                  </li>
                );
              })}
            </ul>
            {shownFile && (
              <div ref={fileBox} onMouseUp={onSelect} onTouchEnd={onSelect} onKeyUp={onSelect}>
                <Suspense fallback={<div className="mt-2 h-48 animate-pulse rounded-xl bg-slate-100" />}><SubmissionViewer key={shownFile.url} file={shownFile} account={account} onClose={() => setPreview(null)} /></Suspense>
              </div>
            )}
          </div>
        )}
        <div ref={box} onMouseUp={onSelect} onTouchEnd={onSelect} onKeyUp={onSelect} className="staff-sub max-h-[50vh] overflow-auto p-4" dir="auto">
          {text ? <SafeHtml html={text} />
            : fetching ? <p className="text-sm text-slate-500">{t("grading.fetching")}</p>
            : <p className="text-sm text-slate-500">{files.length ? t("grading.noTextFiles") : sub.status === "new" ? t("grading.notSubmitted") : t("grading.nothingFound")}
                {!files.length && graderUrl && <> <a href={graderUrl} target="_blank" rel="noopener" className="text-brand-700 underline">{t("grading.openInMoodle")}</a></>}</p>}
        </div>
      </div>

      {!!drafts.length && (
        <div className="rounded-2xl bg-violet-50 p-3 text-sm">
          <div className="mb-1 flex items-center gap-2"><b><AppIcon n="sparkles" /> {t("grading.aiDrafts")}</b><span className="text-xs text-slate-600">{t("grading.aiReview")}</span>
            <button type="button" className="ms-auto text-xs text-brand-700 hover:underline" onClick={() => void save((x) => ({ ...x, pins: x.pins.map((p) => ({ ...p, draft: false })) }))}>{t("grading.acceptAll")}</button></div>
          <ul className="space-y-1">{drafts.map((p) => <li key={p.id} className="flex items-start gap-2"><span><AppIcon n={CAT_ICON[p.cat]} /></span><span className="min-w-0 flex-1">{p.quote && <code className="me-1 rounded bg-white px-1" dir="ltr">{p.quote}</code>}{p.comment}</span>
            <button type="button" onClick={() => void setPin(p.id, { draft: false })} className="text-xs text-emerald-700 hover:underline">{t("grading.accept")}</button>
            <button type="button" onClick={() => void delPin(p.id)} className="text-xs text-red-700 hover:underline">{t("grading.reject")}</button></li>)}</ul>
        </div>
      )}

      {g.pins.some((p) => !p.draft) && (
        <ul className="space-y-1.5" aria-label={t("grading.pins")}>
          {g.pins.filter((p) => !p.draft).map((p) => (
            <li key={p.id} className="flex items-start gap-2 rounded-xl bg-white p-2 ring-1 ring-slate-200">
              <span className={`pill ${CAT_CLS[p.cat]} shrink-0`}><AppIcon n={CAT_ICON[p.cat]} /> {labels[p.cat]}</span>
              <div className="min-w-0 flex-1 space-y-1">
                {p.quote && <code className="block truncate rounded bg-slate-50 px-1.5 text-xs" dir="ltr">{p.quote}</code>}
                <Input defaultValue={p.comment} placeholder={p.cat === "note" ? t("grading.notePh") : t("grading.commentPh")} onBlur={(e) => void setPin(p.id, { comment: e.target.value })} className="!py-1 text-sm" aria-label={t("grading.pinComment")} />
              </div>
              <button type="button" onClick={() => void delPin(p.id)} aria-label={t("grading.remove")} className="px-1 text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-3 md:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            {rubric.questions.map((q) => (
              <label key={q.id} className="text-xs text-slate-600">{q.label} <span className="text-slate-400">/ {q.max}</span>
                <Input type="number" min={0} max={q.max} step="0.5" disabled={!editable.includes(q.id)} value={g.q[q.id] ?? ""} aria-label={t("grading.scoreFor", { q: q.label })}
                  onChange={(e) => { const v = e.target.value === "" ? null : Math.max(0, Math.min(q.max, Number(e.target.value))); void save((x) => ({ ...x, q: { ...x.q, [q.id]: v } })); }} className="mt-0.5 !w-20 !py-1" />
              </label>
            ))}
          </div>
          {!!rubric.deductions.length && <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("grading.deductions")}>
            {rubric.deductions.map((d) => { const on = g.deductions.includes(d.id); return (
              <button key={d.id} type="button" aria-pressed={on} onClick={() => void save((x) => ({ ...x, deductions: on ? x.deductions.filter((y) => y !== d.id) : [...x.deductions, d.id] }))}
                className={`rounded-full px-2.5 py-0.5 text-xs ring-1 ${on ? "bg-red-600 text-white ring-red-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-red-50"}`}><bdi dir="ltr">−{Math.abs(d.points)}</bdi> {d.label}</button>); })}
          </div>}
          <div className="text-2xl font-bold">{total ?? "—"} <span className="text-sm font-normal text-slate-500">/ {rubricMax(rubric)}</span></div>
          {team && sub.groupId && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={toGroup} onChange={(e) => setToGroup(e.target.checked)} />{t("grading.toGroup", { n: members.length })}</label>}
          <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={!!g.recheck} onChange={(e) => void save((x) => ({ ...x, recheck: e.target.checked }))} /><AppIcon n="refresh" /> {t("grading.recheck")}</label>
        </div>
        <div className="min-w-0 space-y-2">
          <label className="block text-xs text-slate-600">{t("grading.comment")}<Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} dir="auto" className="mt-0.5" /></label>
          <label className="block text-xs text-slate-600"><AppIcon n="lock" /> {t("grading.staffNote")}<Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} dir="auto" placeholder={t("grading.staffNotePh")} className="mt-0.5" /></label>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setConfirm(true)} disabled={total === null || (!isDemo() && !account)}><AppIcon n="upload" /> {t("grading.toMoodle")}</Button>
            {g.savedToMoodle && <span className="text-xs text-emerald-700"><AppIcon n="check" /> {t("grading.savedAt", { at: new Date(g.savedToMoodle).toLocaleString() })}</span>}
          </div>
        </div>
      </div>

      {confirm && createPortal(
        <div ref={confirmBox} className="fixed inset-0 z-[90] grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={t("grading.confirmTitle")}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-xl">
            <h3 className="font-bold">{t("grading.confirmTitle")}</h3>
            <p className="text-sm">{t("grading.confirmText", { name: sub.name, total, max: rubricMax(rubric) })}{toGroup && sub.groupId ? ` ${t("grading.confirmGroup", { n: members.length })}` : ""}</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-2 font-sans text-xs" dir="auto">{feedbackText({ ...g, comment }, rubric, labels) || t("grading.noFeedback")}</pre>
            <p className="text-xs text-slate-500">{t("grading.confirmNote")}</p>
            <div className="flex justify-end gap-2"><Button variant="subtle" onClick={() => setConfirm(false)}>{t("grading.cancel")}</Button><Button onClick={() => void toMoodle()}>{t("grading.confirmSave")}</Button></div>
          </div>
        </div>, document.body)}

      {ai === "ask" && createPortal(
        <div ref={aiBox} className="fixed inset-0 z-[90] grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={t("grading.aiTitle")}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-xl">
            <h3 className="font-bold"><AppIcon n="sparkles" /> {t("grading.aiTitle")}</h3>
            <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">{(t("grading.aiTerms") as string).split(" | ").map((x) => <li key={x}>{x}</li>)}</ul>
            <Alert tone="warn">{t("grading.aiPolicy")}</Alert>
            <div className="flex justify-end gap-2"><Button variant="subtle" onClick={() => setAi("idle")}>{t("grading.cancel")}</Button><Button onClick={() => void runAi()}>{t("grading.aiGo")}</Button></div>
          </div>
        </div>, document.body)}
    </section>
  );
}
