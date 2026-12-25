/** One student's work: the file on one side, the grade on the other. Files, marks and AI suggestions stay in memory. */
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { Account, Assignment, Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { useNarrow } from "../workspace/pane";
import { useFocusTrap } from "./useFocusTrap";
import { missingQuestions, PIN_CATS, asOverride, applyToGroup, emptyGrade, feedbackText, rescale, rubricMax, shownTotal, totalFor, type Grade, type Pin, type PinCat, type Question, type Rubric, type Sub } from "../staff/grading";
import { DEFAULT_RUBRIC, loadOneSubmission, updateWs } from "../staff/workspace";
import { bestFile, kindByName } from "../staff/submissionFormats";
import { docKey, dropDed, setTool, stampedPoints, useDedMarks, useDoc, useMarkedFiles, useTool } from "../staff/annotate";
import { keepQuote, quietSave, quoteOf, withQuotes } from "../staff/session";
import { AttachContext, AttachError, arrived, assignRules, draftWith, type AssignRules, makeMarked, sent } from "../staff/attach";
import { useRam } from "../staff/ram";
import { typing } from "../staff/MarkBar";
import { parseSnippet, signed, type SnippetSet } from "../staff/snippets";
import type { Point } from "../staff/aiReview";
import type { SubFile } from "../staff/openFile";
import { AiReview } from "./AiReview";
import { SafeHtml, htmlText } from "./SafeHtml";
import { Alert, Button, Input, Textarea } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

const SubmissionViewer = lazy(() => import("../staff/SubmissionViewer"));
const CAT_ICON: Record<PinCat, string> = { error: "xCircle", good: "checkCircle", question: "help", note: "clipboard" };
const CAT_CLS: Record<PinCat, string> = { error: "pill-urgent", good: "pill-ok", question: "pill-warn", note: "pill-quiet" };
const FILE_ICON = { pdf: "file", image: "image", text: "code", markdown: "file", notebook: "notebook", zip: "archive", docx: "book", other: "clip" } as const;
const ST_CLS = { submitted: "pill-ok", draft: "pill-warn", new: "pill-quiet" } as const;
const pid = () => Math.random().toString(36).slice(2, 9);
const TEXT = "text:";
/** "Question 3" for a bare number; a name the grader wrote stays as it is. */
export const questionName = (q: Question, t: TFunction) => (/^\d+[א-תa-z]?$/i.test(q.label.trim()) ? t("grading.q", { q: q.label }) : q.label);
export interface DeskView { full: boolean; panel: boolean }

export function GradeDesk({ course, account, a, sub, all, nav, team, grade, grades, rubric, snippets, editable, me, labels, view, setView, byQ, left, questions, setByQ, onOpen, onBack, onNext }: {
  /** The question being graded for everyone, or undefined when grading student by student. */
  byQ?: Question; left: number; questions: Question[]; setByQ: (id: string | null) => void;
  course: Course; account?: Account; a: Assignment; sub: Sub; all: Sub[]; nav: Sub[]; team: boolean; grade?: Grade; grades: Record<number, Grade>; rubric: Rubric; snippets?: SnippetSet;
  editable: string[]; me?: string; labels: Record<PinCat, string>; view: DeskView; setView: (v: DeskView) => void; onOpen: (userid: number) => void; onBack: () => void; onNext: () => void;
}) {
  const { t, i18n } = useTranslation();
  const g = grade ?? emptyGrade();
  const [comment, setComment] = useState(g.comment);
  const [note, setNote] = useState(g.staffNote ?? "");
  const [toGroup, setToGroup] = useState(team && !!sub.groupId && !g.override);
  const [sel, setSel] = useState("");
  const [confirm, setConfirm] = useState<false | "stay" | "next">(false);
  const [newDed, setNewDed] = useState("");
  const [quiet, setQuiet] = useState(false);
  const confirmBox = useRef<HTMLDivElement>(null), root = useRef<HTMLElement>(null), box = useRef<HTMLDivElement>(null), main = useRef<HTMLDivElement>(null);
  useFocusTrap(confirmBox, !!confirm, useMemo(() => () => setConfirm(false), []));
  // Some Moodle versions leave files out of the full list: then ask for this one submission.
  const [extra, setExtra] = useState<{ text?: string; files: SubFile[] } | null>(null);
  const [fetching, setFetching] = useState(false);
  useEffect(() => {
    if (isDemo() || !account || sub.status === "new" || sub.text || sub.files?.length) return;
    setFetching(true);
    loadOneSubmission(account, a.assignId, sub).then(setExtra).catch(() => setExtra({ files: [] })).finally(() => setFetching(false));
  }, [account, a.assignId, sub]);
  const text = sub.text ?? extra?.text;
  const files = useMemo(() => (sub.files?.length ? sub.files : extra?.files ?? []), [sub, extra]);
  const [picked, setPicked] = useState<string | null>(null);
  const open = picked ?? bestFile(files, (f) => f.name)?.url ?? TEXT;
  const file = files.find((f) => f.url === open);
  const id = `${a.id}:${sub.groupId && team ? `g${sub.groupId}` : sub.userid}`;
  // The marked file goes to the student with the grade, unless it is switched off here or in the assignment.
  const marks = useMarkedFiles(id), markedFiles = useMemo(() => marks.split("\n").filter(Boolean), [marks]);
  const [rules, setRules] = useState<AssignRules>({}), filesOn = rules.files;
  useEffect(() => { if (!isDemo() && account) void assignRules(account, course, a.assignId).then(setRules); }, [account, a.assignId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [wants, setWants] = useRam(`attach:${a.id}`, true), attaching = markedFiles.length > 0 && wants && filesOn !== false;
  const attach = useMemo(() => (filesOn === false ? null : { on: wants, toggle: () => setWants(!wants) }), [wants, filesOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [sentFiles, setSentFiles] = useRam<string[]>(`attached:${id}`, []);
  const taken = stampedPoints(useDoc(docKey(id, open)).pages);
  const graderUrl = account && a.cmid ? `${account.siteUrl.replace(/\/$/, "")}/mod/assign/view.php?id=${a.cmid}&action=grader&userid=${sub.userid}` : "";
  const members = useMemo(() => (sub.groupId ? all.filter((s) => s.groupId === sub.groupId).map((s) => s.userid) : [sub.userid]), [all, sub]);
  const total = totalFor(g, rubric), ours = rubricMax(rubric), theirs = typeof rules.max === "number" ? rules.max : ours;
  // The rubric here and the assignment in Moodle can be out of different numbers.
  const [asIs, setAsIs] = useRam(`asIs:${a.id}`, false), differ = theirs !== ours, scale = rules.max === "scale";
  const toSend = total === null ? 0 : differ && !(asIs && total <= theirs) ? rescale(total, ours, theirs) : total;
  const at = nav.findIndex((s) => s.userid === sub.userid);
  const go = (d: number) => { const s = nav[at + d]; if (s) onOpen(s.userid); };

  const save = (fn: (g: Grade) => Grade) => updateWs(course.id, (w) => {
    const cur = w.grades[a.id]?.[sub.userid] ?? emptyGrade();
    let next: Grade = { ...fn(cur), by: me, at: Date.now() };
    const byUser = { ...(w.grades[a.id] ?? {}) };
    if (toGroup && sub.groupId) Object.assign(byUser, applyToGroup(byUser, members, { ...next, override: false }, `g${sub.groupId}`));
    else { next = cur.fromGroup ? asOverride(next) : next; byUser[sub.userid] = next; }
    w.grades[a.id] = byUser;
  });
  // Text fields are saved a moment after typing stops, and at once when moving to another student.
  const pending = useRef<Record<string, () => void>>({});
  const later = (k: string, run: () => void) => { const h = setTimeout(() => { delete pending.current[k]; run(); }, 400); pending.current[k] = () => { clearTimeout(h); run(); }; return () => clearTimeout(h); };
  useEffect(() => { if (comment === g.comment) { delete pending.current.comment; return; } return later("comment", () => void save((x) => ({ ...x, comment }))); }, [comment]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (note === (g.staffNote ?? "")) { delete pending.current.note; return; } return later("note", () => void updateWs(course.id, (w) => { const c = w.grades[a.id]?.[sub.userid] ?? emptyGrade(); w.grades[a.id] = { ...(w.grades[a.id] ?? {}), [sub.userid]: { ...c, staffNote: note } }; })); }, [note]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const f of Object.values(pending.current)) f(); }, []);

  // A deduction is one thing in two places: the chip in the grade and the comment on the page. Each follows the other.
  const narrow = useNarrow(1024);
  const tl = useTool(), marked = useDedMarks(id), was = useRef(marked);
  useEffect(() => {
    const old = was.current; was.current = marked;
    if (marked === null || old === marked) return;
    const now = marked.split(" ").filter(Boolean), before = (old ?? "").split(" ").filter(Boolean);
    const on = now.filter((x) => !before.includes(x)), off = before.filter((x) => !now.includes(x));
    void save((x) => ({ ...x, deductions: [...x.deductions.filter((d) => !off.includes(d)), ...on.filter((d) => !x.deductions.includes(d))] }));
  }, [marked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setTool({ tool: "select", put: undefined }), []);
  const dedText = (points: number, label: string) => `\u2066−${Math.abs(points)}\u2069 ${label}`.trim();
  const deduct = (d: { id: string; label: string; points: number }) => {
    if (g.deductions.includes(d.id)) { void save((x) => ({ ...x, deductions: x.deductions.filter((y) => y !== d.id) })); dropDed(id, d.id); if (tl.put?.ded === d.id) setTool({ tool: "select", put: undefined }); return; }
    void save((x) => ({ ...x, deductions: x.deductions.includes(d.id) ? x.deductions : [...x.deductions, d.id] }));
    if (root.current?.querySelector("[data-testid=marks]")) { setTool({ tool: "place", put: { ded: d.id, text: dedText(d.points, d.label) } }); main.current?.scrollIntoView({ block: "nearest" }); }
  };
  /** A deduction written here joins the rubric, so it is one press for the next students. */
  const addDed = (label: string, points: number, key = pid()) => {
    const had = rubric.deductions.find((d) => d.id === key || (d.label === label && Math.abs(d.points) === Math.abs(points)));
    const d = had ?? { id: key, label, points: -Math.abs(points) };
    if (!had) void updateWs(course.id, (w) => { const b = w.rubrics[a.id] ?? DEFAULT_RUBRIC; w.rubrics[a.id] = { ...b, deductions: [...b.deductions, d] }; });
    deduct(d);
  };
  const missing = missingQuestions(g, rubric);
  const askSave = (then: "stay" | "next") => { if (quietSave.has(a.id) && !missing.length && !differ && !scale) void toMoodle(then); else { setQuiet(quietSave.has(a.id)); setConfirm(then); } };

  // Shortcuts by key position, so they work with a Hebrew keyboard too.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if (confirm) return;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !(e.target as HTMLElement).closest(".mk-note") && total !== null) { e.preventDefault(); if (byQ) onNext(); else askSave("next"); return; }
    if (typing(e)) return;
    if (e.key === "Escape" && tl.tool === "place") { setTool({ tool: "select", put: undefined }); return; }
    const rtl = i18n.dir() === "rtl";
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); go((e.key === "ArrowRight") !== rtl ? 1 : -1); return; }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code === "KeyJ") { e.preventDefault(); go(1); } else if (e.code === "KeyK") { e.preventDefault(); go(-1); }
    else if (e.code === "KeyF") { e.preventDefault(); setView({ ...view, full: !view.full }); }
    else if (e.key === "Escape" && view.full && !e.defaultPrevented) setView({ ...view, full: false });
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keyRef.current(e); document.addEventListener("keydown", h); return () => document.removeEventListener("keydown", h); }, []);
  useEffect(() => { if (!view.full) return; const old = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; return () => { document.documentElement.style.overflow = old; }; }, [view.full]);

  // Highlight pinned quotes in the online text (CSS Custom Highlight API where supported; nothing else changes).
  useEffect(() => {
    const reg = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
    const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!reg || !H || !box.current) return;
    const byCat: Record<string, Range[]> = {};
    const walker = document.createTreeWalker(box.current, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = []; let n: Node | null;
    while ((n = walker.nextNode())) nodes.push(n as Text);
    for (const p of g.pins) {
      const q = quoteOf(p); if (!q) continue;
      for (const tn of nodes) { const i = tn.data.indexOf(q); if (i >= 0) { const r = new Range(); r.setStart(tn, i); r.setEnd(tn, i + q.length); (byCat[p.cat] ??= []).push(r); break; } }
    }
    for (const c of PIN_CATS) { if (byCat[c]) reg.set(`pin-${c}`, new H(...byCat[c])); else reg.delete(`pin-${c}`); }
    return () => { for (const c of PIN_CATS) reg.delete(`pin-${c}`); };
  }, [g.pins, text, open]);

  const onSelect = () => { const s = getSelection(); setSel(s && !s.isCollapsed && main.current?.contains(s.anchorNode) && !(s.anchorNode as HTMLElement)?.closest?.("input,textarea") ? s.toString().trim().slice(0, 300) : ""); };
  const addPin = (cat: PinCat, quote: string, words = "") => { const p: Pin = { id: pid(), cat, comment: words }; if (quote) keepQuote(p.id, quote); void save((x) => ({ ...x, pins: [...x.pins, p] })); setSel(""); getSelection()?.removeAllRanges(); };
  const setPin = (pin: string, patch: Partial<Pin>) => save((x) => ({ ...x, pins: x.pins.map((p) => (p.id === pin ? { ...p, ...patch } : p)) }));
  const delPin = (pin: string) => save((x) => ({ ...x, pins: x.pins.filter((p) => p.id !== pin) }));
  const insert = (s: string) => { setComment((c) => (c.trim() ? `${c.trimEnd()}\n\n${s}` : s)); toast(t("desk.inserted")); };
  const addLine = (s: string) => setComment((c) => (c.trim() ? `${c.trimEnd()}\n${s}` : s));
  const fromAi = (p: Point) => { addPin(p.points ? "error" : "good", p.quote ?? "", `${p.page ? `${t("aiRev.page", { n: p.page })}: ` : ""}${p.text}`); toast(t("desk.pinAdded")); };
  const words = () => feedbackText(withQuotes({ ...g, comment }), rubric, labels);

  async function toMoodle(then: "stay" | "next") {
    setConfirm(false);
    if (total === null || busy || scale) return;
    setBusy(true);
    const fb = words().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>");
    try {
      const files = attaching ? await makeMarked(markedFiles) : [], group = toGroup && !!sub.groupId;
      let came: boolean | null = true;
      if (!isDemo()) {
        const { clientFor } = await import("../moodle/sync");
        const c = await clientFor(account!), who = { assignId: a.assignId, userid: sub.userid, groupid: sub.groupId };
        const draft = files.length ? await draftWith(c, { ...who, members: group ? members : undefined }, files.map((f) => f.file)) : undefined;
        await c.saveGrade(a.assignId, sub.userid, toSend, fb, group, draft);
        if (files.length) came = await arrived(c, who, files.map((f) => f.file));
      }
      await save((x) => ({ ...x, comment, savedToMoodle: Date.now() }));
      if (files.length && came !== false) { sent(files); setSentFiles(files.map((f) => f.file.name)); }
      if (came === false) { toast(t("attach.notThere"), 8000); return; } // stay here, so the file can still be downloaded
      toast(isDemo() ? t(files.length ? "attach.savedDemo" : "grading.savedDemo") : t(files.length ? "attach.saved" : "grading.saved"), 3500);
      if (then === "next") onNext();
    } catch (e) { toast(e instanceof AttachError ? t(`attach.err.${e.code}`, { file: e.message }) : `${t("grading.saveFailed")} ${(e as Error).message}`.trim(), 8000); }
    finally { setBusy(false); }
  }

  const pins = g.pins.filter((p) => !p.draft);
  const tabCls = (on: boolean) => `flex min-h-9 min-w-0 max-w-[14rem] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs ${on ? "bg-brand-100 font-medium text-brand-800" : "text-slate-600 hover:bg-slate-100"}`;
  const tabs = (
    <div role="tablist" aria-label={t("desk.files")} className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
      {files.map((f) => <button key={f.url} type="button" role="tab" aria-selected={open === f.url} onClick={() => setPicked(f.url)} className={tabCls(open === f.url)} title={f.name}><AppIcon n={FILE_ICON[kindByName(f.name)]} /> <bdi className="truncate">{f.name}</bdi></button>)}
      {(text || !files.length) && <button type="button" role="tab" aria-selected={open === TEXT} onClick={() => setPicked(TEXT)} className={tabCls(open === TEXT)}><AppIcon n="text" /> {t("desk.onlineText")}</button>}
    </div>
  );
  const icon = (n: string, label: string, run: () => void, o: { off?: boolean; on?: boolean; flip?: boolean; keys?: string } = {}) => (
    <button type="button" className={`mk-btn shrink-0 ${o.on ? "bg-brand-100 text-brand-800" : "text-slate-600 hover:bg-slate-100"}`} disabled={o.off} aria-pressed={o.on} onClick={run} aria-label={label} title={o.keys ? `${label} (${o.keys})` : label}><AppIcon n={n} className={o.flip ? "rtl:-scale-x-100" : undefined} /></button>
  );
  const mark = (s: Sub) => { const v = shownTotal(s, grades[s.userid], rubric); return v !== null ? ` · ${v}` : s.status === "new" ? ` · ${t("grading.st.new")}` : ""; };

  const scoreOf = (q: Question) => (
                  <label key={q.id} className="flex flex-col text-xs text-slate-600"><span className={byQ && narrow ? "sr-only" : undefined}>{q.label} <span className="text-slate-500">/ {q.max}</span></span>
                    <Input type="number" min={0} max={q.max} step="0.5" disabled={!editable.includes(q.id)} value={g.q[q.id] ?? ""} aria-label={t("grading.scoreFor", { q: q.label })}
                      onChange={(e) => { const v = e.target.value === "" ? null : Math.max(0, Math.min(q.max, Number(e.target.value))); void save((x) => ({ ...x, q: { ...x.q, [q.id]: v } })); }} autoFocus={!!byQ && matchMedia("(pointer: fine)").matches}
                      onKeyDown={(e) => { if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return; e.preventDefault(); if (byQ) return onNext(); const all = [...e.currentTarget.closest("[data-scores]")!.querySelectorAll("input")], next = all[all.indexOf(e.currentTarget) + 1]; if (next) next.focus(); else e.currentTarget.blur(); }}
                      className={`mt-0.5 !py-1 text-center font-semibold tabular-nums ${byQ ? "!w-28 !text-2xl" : "!w-20"}`} />
                  </label>
  );

  return (
    <section ref={root} id="grade-pane" data-desk className={`desk scroll-mt-20 bg-white ${view.full ? "full" : ""}`} role={view.full ? "dialog" : undefined} aria-modal={view.full || undefined} aria-label={sub.name}>
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-2 py-1.5">
        {icon("rows", t("desk.back"), onBack)}
        {icon("prev", t("desk.prev"), () => go(-1), { off: at <= 0, keys: "K" })}
        <select value={sub.userid} onChange={(e) => onOpen(Number(e.target.value))} aria-label={t("desk.student")} className="min-h-9 min-w-0 max-w-[15rem] flex-1 truncate rounded-lg bg-transparent px-1 text-base font-bold hover:bg-slate-100">
          {nav.map((s) => <option key={s.userid} value={s.userid}>{s.name}{mark(s)}</option>)}
        </select>
        {icon("next", t("desk.next"), () => go(1), { off: at < 0 || at >= nav.length - 1, keys: "J" })}
        <span className="text-xs tabular-nums text-slate-500 max-sm:hidden" dir="ltr">{at + 1}/{nav.length}</span>
        <span className="order-last flex basis-full flex-wrap items-center gap-1 lg:order-none lg:ms-auto lg:basis-auto">
          <span className="px-1 text-xs tabular-nums text-slate-500 sm:hidden" dir="ltr">{at + 1}/{nav.length}</span>
          <span className={`pill ${sub.late ? "pill-warn" : ST_CLS[sub.status]}`}><AppIcon n={sub.late ? "alarm" : sub.status === "submitted" ? "check" : "clock"} /> {sub.late ? t("grading.late") : t(`grading.st.${sub.status}`)}</span>
          {sub.groupName && <span className="pill pill-quiet"><AppIcon n="users" /> {sub.groupName}</span>}
          {byQ && <select value={byQ.id} onChange={(e) => setByQ(e.target.value || null)} aria-label={t("grading.byQuestion")} className="min-h-8 rounded-lg bg-brand-100 px-2 text-xs font-semibold text-brand-800">{questions.map((x) => <option key={x.id} value={x.id}>{questionName(x, t)}</option>)}<option value="">{t("grading.byStudent")}</option></select>}
          {g.fromGroup && !g.override && <span className="pill pill-quiet">{t("grading.fromGroup")}</span>}
          {g.override && <span className="pill pill-warn">{t("grading.overridden")}</span>}
          {typeof sub.moodleGrade === "number" && <span className="pill pill-info" title={t("grading.moodleGradesHint")}><AppIcon n="cap" /> {t("grading.inMoodle")}: <bdi dir="ltr">{sub.moodleGrade}</bdi></span>}
        </span>
        <span className="hidden lg:flex">{icon("panel", view.panel ? t("desk.hidePanel") : t("desk.showPanel"), () => setView({ ...view, panel: !view.panel }), { on: view.panel, flip: true })}</span>
        <span className="ms-auto lg:hidden">{icon("cap", t("desk.toGrade"), () => root.current?.querySelector(".desk-side")?.scrollIntoView({ behavior: "smooth", block: "start" }))}</span>
        {icon(view.full ? "shrink" : "expand", view.full ? t("desk.exitFocus") : t("desk.focus"), () => setView({ ...view, full: !view.full }), { keys: "F" })}
      </div>

      <div className={`desk-in ${view.panel ? "open" : ""}`}>
        <div ref={main} className="desk-main" onMouseUp={onSelect} onTouchEnd={onSelect} onKeyUp={onSelect}>
          {file ? <Suspense fallback={<div className="sv-body animate-pulse bg-slate-100" />}><AttachContext value={attach}><SubmissionViewer key={file.url} file={file} account={account} submission={id} tabs={tabs} /></AttachContext></Suspense> : (
            <div className="sv">
              <div className="flex border-b border-slate-200 px-2 py-1">{tabs}</div>
              <div className="sv-col"><div ref={box} className="sv-body staff-sub p-4" dir="auto" tabIndex={0} role="region" aria-label={t("desk.onlineText")}>
                {text ? <SafeHtml html={text} /> : fetching ? <p className="text-sm text-slate-500">{t("grading.fetching")}</p>
                  : <p className="text-sm text-slate-500">{sub.status === "new" ? t("grading.notSubmitted") : t("grading.nothingFound")}{graderUrl && sub.status !== "new" && <> <a href={graderUrl} target="_blank" rel="noopener" className="text-brand-700 underline">{t("grading.openInMoodle")}</a></>}</p>}
              </div></div>
            </div>
          )}
          {tl.tool === "place" && tl.put && (
            <div role="status" data-testid="place-hint" className="absolute inset-x-2 bottom-2 z-20 mx-auto flex w-fit max-w-[95%] animate-pop items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-sm text-white shadow-xl">
              <AppIcon n="pointer" /><span>{t("desk.place")} <bdi className="font-semibold">{tl.put.text}</bdi></span>
              <button type="button" className="rounded-lg px-2 py-1 text-xs hover:bg-white/15" onClick={() => setTool({ tool: "select", put: undefined })}>{t("desk.noPlace")}</button>
            </div>
          )}
          {sel && (
            <div role="toolbar" aria-label={t("grading.pinBar")} className="absolute inset-x-2 bottom-2 z-20 mx-auto flex w-fit max-w-[95%] animate-pop flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl">
              <span className="px-1 text-slate-600">{t("grading.pinSelected")}</span>
              {PIN_CATS.map((c) => <button key={c} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addPin(c, sel)} className={`pill ${CAT_CLS[c]} min-h-8 hover:opacity-80`}><AppIcon n={CAT_ICON[c]} /> {labels[c]}</button>)}
            </div>
          )}
        </div>

        <aside className={`desk-side ${view.panel ? "" : "lg:hidden"}`} aria-label={t("desk.panel")}>
          <div className="desk-scroll space-y-3 p-3">
            <section className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200" aria-label={t("desk.grade")}>
              <div className="flex items-center gap-2 text-sm font-semibold">{t("desk.grade")}
                {taken > 0 && <span className="pill pill-urgent ms-auto" title={t("desk.stampedHint")}>{t("desk.stamped")} <bdi dir="ltr">−{taken}</bdi></span>}</div>
              {!(byQ && narrow) && <div className="flex flex-wrap gap-2" data-scores>
                {(byQ ? [byQ] : rubric.questions).map((q) => scoreOf(q))}
              </div>}
              {byQ && rubric.questions.length > 1 && <p className="text-xs text-slate-500">{t("desk.otherQuestions")} {rubric.questions.filter((x) => x.id !== byQ.id).map((x) => `${x.label}: ${g.q[x.id] ?? "—"}`).join(" · ")}</p>}
              {!!rubric.deductions.length && <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("grading.deductions")}>
                {rubric.deductions.map((d) => { const on = g.deductions.includes(d.id); return (
                  <button key={d.id} type="button" aria-pressed={on} onClick={() => deduct(d)}
                    className={`rounded-full px-2.5 py-1 text-xs ring-1 ${on ? "bg-red-600 text-white ring-red-600" : "bg-white text-slate-700 ring-slate-300 hover:bg-red-50"}`}><bdi dir="ltr">−{Math.abs(d.points)}</bdi> {d.label}</button>); })}
              </div>}
              <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const p = parseSnippet(newDed); if (!p?.pts) { toast(t("desk.dedHint")); return; } addDed(p.text, p.pts); setNewDed(""); }}>
                <Input value={newDed} onChange={(e) => setNewDed(e.target.value)} dir="auto" maxLength={120} placeholder={t("desk.dedPh")} aria-label={t("desk.newDed")} className="min-w-0 flex-1 !py-1 text-sm" />
                <button type="submit" className="act" disabled={!newDed.trim()} aria-label={t("grading.addDeduction")}><AppIcon n="plus" /></button>
              </form>
              {team && sub.groupId && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={toGroup} onChange={(e) => setToGroup(e.target.checked)} />{t("grading.toGroup", { n: members.length })}</label>}
            </section>

            <section className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200" aria-label={t("grading.comment")}>
              <label className="block text-sm font-semibold">{t("grading.comment")}<Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={5} dir="auto" className="mt-1 !font-normal" /></label>
              {!!snippets?.items.length && <details className="text-xs"><summary className="cursor-pointer text-slate-600">{t("desk.snippets")}</summary>
                <div className="mt-1.5 flex flex-wrap gap-1">{snippets.items.slice(0, 14).map((s) => <button key={s.id} type="button" onClick={() => (s.pts < 0 ? addDed(s.text, s.pts, s.id) : addLine(`${s.text}${s.pts ? ` (\u2066${signed(s.pts)}\u2069)` : ""}`))} className="rounded-lg bg-slate-100 px-2 py-1 text-start text-slate-700 hover:bg-slate-200" dir="auto">{s.text}{s.pts ? <bdi dir="ltr" className="ms-1 text-slate-500">{signed(s.pts)}</bdi> : null}</button>)}</div></details>}
              {pins.length > 0 && (
                <ul className="space-y-1.5 border-t border-slate-100 pt-2" aria-label={t("grading.pins")}>
                  {pins.map((p) => { const q = quoteOf(p); return (
                    <li key={p.id} className="flex items-start gap-1.5">
                      <span className={`pill ${CAT_CLS[p.cat]} mt-1 shrink-0`} role="img" aria-label={labels[p.cat]} title={labels[p.cat]}><AppIcon n={CAT_ICON[p.cat]} /></span>
                      <div className="min-w-0 flex-1">
                        {q && <code className="block truncate rounded bg-slate-50 px-1.5 text-xs" dir="ltr">{q}</code>}
                        <Input defaultValue={p.comment} placeholder={p.cat === "note" ? t("grading.notePh") : t("grading.commentPh")} onBlur={(e) => void setPin(p.id, { comment: e.target.value })} dir="auto" className="!py-1 text-sm" aria-label={t("grading.pinComment")} />
                      </div>
                      <button type="button" onClick={() => void delPin(p.id)} aria-label={t("grading.remove")} className="px-1 py-1.5 text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
                    </li>
                  ); })}
                </ul>
              )}
              {markedFiles.length > 0 && (filesOn === false
                ? <p className="rounded-xl pill-warn px-3 py-2 text-xs" data-attach-off>{t("attach.off")}</p>
                : <label className="flex items-center gap-2 text-sm" data-attach><input type="checkbox" checked={wants} onChange={(e) => setWants(e.target.checked)} /> <span><AppIcon n="clip" /> {t("attach.label", { count: markedFiles.length })}</span></label>)}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="subtle" onClick={() => askSave("stay")} disabled={busy || total === null || (!isDemo() && !account)}><AppIcon n="upload" /> {t("grading.toMoodle")}</Button>
                <Button variant="subtle" onClick={() => void navigator.clipboard?.writeText(words()).then(() => toast(t("md.copied")), () => {})} disabled={!words().trim()}><AppIcon n="copy" /> {t("desk.copyFeedback")}</Button>
              </div>
              {total === null && <p className="text-xs text-slate-500">{t("desk.needGrade")}</p>}
              {g.savedToMoodle && <p className="text-xs text-emerald-700"><AppIcon n="check" /> {t("grading.savedAt", { at: new Date(g.savedToMoodle).toLocaleString() })}{sentFiles.length > 0 && <> · <AppIcon n="clip" /> <bdi>{sentFiles.join(", ")}</bdi></>}</p>}
            </section>

            {!fetching && <AiReview id={id} course={course.fullname || course.shortname} text={htmlText(text ?? "")} files={files} account={account} rubric={rubric} names={all.map((s) => s.name)} onInsert={insert} onPin={fromAi} />}

            <details className="rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200" open={!!note || undefined}>
              <summary className="cursor-pointer text-slate-700"><AppIcon n="lock" /> {t("grading.staffNote")}</summary>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} dir="auto" placeholder={t("grading.staffNotePh")} aria-label={t("grading.staffNote")} className="mt-1.5" />
            </details>
            <label className="flex items-center gap-1.5 px-1 text-xs"><input type="checkbox" checked={!!g.recheck} onChange={(e) => void save((x) => ({ ...x, recheck: e.target.checked }))} /><AppIcon n="refresh" /> {t("grading.recheck")}</label>
            <p className="px-1 text-[11px] leading-snug text-slate-500"><AppIcon n="lock" /> {t("desk.ram")}</p>
          </div>
        </aside>
      </div>
      <div className="desk-foot" role="group" aria-label={t("desk.finish")}>
        {byQ && narrow ? <span data-scores className="flex items-center gap-1.5">{scoreOf(byQ)}<span className="text-sm text-slate-500" data-testid="desk-total">/ {byQ.max}</span></span> : <button type="button" className="flex items-baseline gap-1 rounded-lg px-1" onClick={() => root.current?.querySelector(".desk-side")?.scrollIntoView({ behavior: "smooth", block: "start" })} aria-label={`${t("desk.grade")}: ${total ?? "—"} / ${rubricMax(rubric)}`}>
          <span className={`text-3xl font-bold tabular-nums ${total === null ? "text-slate-400" : ""}`} data-testid="desk-total">{total ?? "—"}</span><span className="text-sm text-slate-500">/ {rubricMax(rubric)}</span></button>}
        <span className="min-w-0 flex-1 truncate text-xs text-slate-500 max-sm:hidden">{byQ ? t("desk.leftQ", { n: left }) : missing.length ? t("desk.missing", { list: missing.map((x) => x.label).join(", ") }) : ""}</span>
        <span className="ms-auto flex items-center gap-2">
          {byQ ? <Button onClick={onNext}>{t("grading.next")} <AppIcon n="next" /></Button> : <>
            <Button variant="subtle" onClick={onNext} aria-label={t("grading.next")} title={t("desk.skip")}><span className="max-sm:hidden">{t("grading.next")} </span><AppIcon n="next" /></Button>
            <Button onClick={() => askSave("next")} disabled={busy || total === null || (!isDemo() && !account)} title="Ctrl+Enter" data-testid="save-next"><AppIcon n="check" /> {busy ? t("attach.sending") : t("desk.saveNext")}</Button></>}
        </span>
      </div>

      {confirm && createPortal(
        <div ref={confirmBox} className="fixed inset-0 z-[90] grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={t("grading.confirmTitle")}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-xl">
            <h3 className="font-bold">{t("grading.confirmTitle")}</h3>
            <p className="text-sm">{t("grading.confirmText", { name: sub.name, total, max: rubricMax(rubric) })}{toGroup && sub.groupId ? ` ${t("grading.confirmGroup", { n: members.length })}` : ""}</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-2 font-sans text-xs" dir="auto">{words() || t("grading.noFeedback")}</pre>
            {scale && <Alert tone="error">{t("grading.scaleOnly")}</Alert>}
            {differ && total !== null && (
              <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-other-max>
                <p>{t("grading.otherMax", { ours, theirs })}</p>
                {[false, true].map((v) => <label key={String(v)} className="flex items-center gap-2"><input type="radio" name="as-is" checked={(asIs && total <= theirs) === v} disabled={v && total > theirs} onChange={() => setAsIs(v)} /> {t(v ? "grading.sendAsIs" : "grading.sendScaled", { n: v ? total : rescale(total, ours, theirs), theirs })}</label>)}
              </div>
            )}
            {attaching && <p className="flex items-start gap-2 text-sm" data-attach-confirm><AppIcon n="clip" /> <span>{t("attach.confirm", { count: markedFiles.length })}</span></p>}
            {missing.length > 0 && <p className="rounded-xl pill-warn px-3 py-2 text-sm">{t("desk.missing", { list: missing.map((x) => x.label).join(", ") })}</p>}
            <p className="text-xs text-slate-500">{t("grading.confirmNote")}</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />{t("desk.quiet")}</label>
            <div className="flex justify-end gap-2"><Button variant="subtle" onClick={() => setConfirm(false)}>{t("grading.cancel")}</Button><Button onClick={() => { if (quiet) quietSave.add(a.id); else quietSave.delete(a.id); void toMoodle(confirm); }} disabled={scale}>{t("grading.confirmSave")}</Button></div>
          </div>
        </div>, document.body)}
    </section>
  );
}
