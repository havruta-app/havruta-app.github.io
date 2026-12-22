/** Grading comments bank: tap what fits, the score adds up, copy the feedback. No student names are kept. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, type Course } from "../db/db";
import { EMPTY_SET, feedback, parseSnippet, scoreOf, signed, type SnippetSet } from "../staff/snippets";
import { updateWs, useWorkspace } from "../staff/workspace";
import { fromFile } from "../share/codec";
import { ShareButton } from "../share/ShareButton";
import { courseName } from "../courses/prefs";
import { toast } from "./fx";
import { Alert, Button, Card, Input, Select, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const today = () => new Date().toLocaleDateString("en-CA");
export default function Snippets({ course }: { course: Course }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("en") ? "en" : "he";
  const ws = useWorkspace(course.id);
  const works = useLiveQuery(() => db.assignments.where("courseId").equals(course.id).toArray(), [course.id]) ?? [];
  const [target, setTarget] = useState("course");
  const own = ws?.snippets?.[target], set: SnippetSet = own ?? (target !== "course" ? ws?.snippets?.course : undefined) ?? EMPTY_SET;
  const [on, setOn] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [extra, setExtra] = useState(0);
  const [line, setLine] = useState("");
  const [cat, setCat] = useState("");
  const [edit, setEdit] = useState(false);
  const [err, setErr] = useState("");
  const [counted, setCounted] = useState(false);
  const count = ws?.graded?.day === today() ? ws.graded.n : 0;
  const cats = useMemo(() => [...new Set(set.items.map((s) => s.cat ?? ""))], [set]);
  const ordered = useMemo(() => cats.flatMap((c) => set.items.filter((s) => (s.cat ?? "") === c)), [set, cats]);
  const score = scoreOf(set, on, extra);

  const save = (fn: (s: SnippetSet) => SnippetSet) => updateWs(course.id, (w) => ({ ...w, snippets: { ...w.snippets, [target]: fn(w.snippets?.[target] ?? w.snippets?.course ?? EMPTY_SET) } }));
  const toggle = (id: string) => setOn((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const copy = useCallback(async () => {
    try { await navigator.clipboard.writeText(feedback(set, on, note, extra, lang)); } catch { setErr(t("factor.copyFailed")); return; }
    toast(t("snippets.copied"));
    if (!counted) { setCounted(true); await updateWs(course.id, (w) => ({ ...w, graded: { day: today(), n: (w.graded?.day === today() ? w.graded.n : 0) + 1 } })); }
  }, [set, on, note, extra, lang, counted, course.id, t]);
  const reset = () => { setOn(new Set()); setNote(""); setExtra(0); setCounted(false); };

  const keys = useRef({ copy, ordered });
  keys.current = { copy, ordered };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "KeyC") { e.preventDefault(); void keys.current.copy(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable], [role=dialog]")) return;
      const s = /^[1-9]$/.test(e.key) ? keys.current.ordered[Number(e.key) - 1] : undefined;
      if (s) { e.preventDefault(); toggle(s.id); }
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const s = parseSnippet(line);
    if (!s || set.items.length >= 100) return;
    await save((x) => ({ ...x, items: [...x.items, { id: crypto.randomUUID(), ...s, ...(cat.trim() ? { cat: cat.trim().slice(0, 40) } : {}) }] }));
    setLine("");
  }
  async function load(f?: File) {
    if (!f) return;
    try {
      const i = await fromFile(f);
      if (i.t !== "rubric") throw new Error();
      const { mergeSet } = await import("../staff/snippets");
      await save((x) => mergeSet(x, i.set)); setErr("");
    } catch { setErr(t("snippets.badFile")); }
  }
  const title = works.find((a) => a.id === target)?.name ?? courseName(course);

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-bold text-slate-900"><AppIcon n="write" /> {t("snippets.title")}</h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700" data-testid="graded-today">{t("snippets.today", { count })}</span>
        <Select value={target} onChange={(e) => { setTarget(e.target.value); reset(); }} aria-label={t("snippets.for")} className="!w-full sm:!w-auto sm:max-w-xs sm:ms-auto">
          <option value="course">{t("snippets.wholeCourse")}</option>{works.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
      </div>
      {err && <Alert tone="warn">{err}</Alert>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          {!set.items.length && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("snippets.empty")}</p>}
          {cats.map((c) => (
            <div key={c} className="space-y-1.5">
              {c && <p className="text-xs font-semibold text-slate-500" dir="auto">{c}</p>}
              <div className="flex flex-wrap gap-2">
                {ordered.filter((s) => (s.cat ?? "") === c).map((s) => { const k = ordered.indexOf(s) + 1, active = on.has(s.id); return (
                  <span key={s.id} className="inline-flex max-w-full items-stretch">
                    <button type="button" aria-pressed={active} onClick={() => toggle(s.id)}
                      className={`flex min-h-10 min-w-0 items-center gap-2 rounded-xl px-3 py-1.5 text-start text-sm transition-colors ${active ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-800 hover:bg-slate-200"}`}>
                      {k <= 9 && <kbd className={`hidden text-xs sm:inline ${active ? "text-white/80" : "text-slate-500"}`}>{k}</kbd>}
                      <span className="min-w-0 break-words" dir="auto">{s.text}</span><bdi dir="ltr" className="shrink-0 text-xs font-bold tabular-nums">{signed(s.pts)}</bdi></button>
                    {edit && <button type="button" aria-label={t("snippets.remove", { text: s.text })} className="min-w-9 text-slate-500 hover:text-red-700" onClick={() => void save((x) => ({ ...x, items: x.items.filter((y) => y.text !== s.text || y.pts !== s.pts) }))}><AppIcon n="x" /></button>}
                  </span>); })}
              </div>
            </div>
          ))}
          <form onSubmit={(e) => void add(e)} className="flex flex-wrap gap-2">
            <Input value={line} onChange={(e) => setLine(e.target.value)} maxLength={320} dir="auto" placeholder={t("snippets.placeholder")} aria-label={t("snippets.newOne")} className="min-w-48 flex-1" />
            <Input value={cat} onChange={(e) => setCat(e.target.value)} maxLength={40} dir="auto" placeholder={t("snippets.category")} aria-label={t("snippets.category")} className="min-w-40 flex-1" />
            <Button type="submit" variant="subtle" disabled={!line.trim()}><AppIcon n="plus" /> {t("snippets.add")}</Button>
          </form>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-1.5">{t("snippets.max")}<Input type="number" min={1} max={1000} dir="ltr" key={`${target}-${set.max}`} defaultValue={set.max} className="!w-20 text-center" onBlur={(e) => { const n = e.target.valueAsNumber; if (n > 0 && n <= 1000 && n !== set.max) void save((x) => ({ ...x, max: n })); }} /></label>
            <Select value={set.from} onChange={(e) => { const from = e.target.value === "zero" ? "zero" as const : "max" as const; void save((x) => ({ ...x, from })); }} aria-label={t("snippets.from")} className="!w-auto"><option value="max">{t("snippets.fromMax")}</option><option value="zero">{t("snippets.fromZero")}</option></Select>
            <button type="button" className="min-h-9 text-brand-700 hover:underline" aria-pressed={edit} onClick={() => setEdit(!edit)}>{t(edit ? "common.done" : "snippets.edit")}</button>
            <label className="inline-flex min-h-9 cursor-pointer items-center text-brand-700 hover:underline">{t("snippets.load")}<input type="file" accept=".json" className="sr-only" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} /></label>
            {set.items.length > 0 && <ShareButton build={() => ({ v: 1, t: "rubric", title, course: courseName(course), set: { max: set.max, from: set.from, items: set.items.map(({ text, pts, cat }) => ({ text, pts, ...(cat ? { cat } : {}) })) } })} />}
          </div>
        </div>
        <aside className="space-y-3 rounded-xl bg-slate-50 p-3 lg:sticky lg:top-20 lg:self-start">
          <p className="text-center" dir="ltr" aria-live="polite"><span className="text-4xl font-extrabold tabular-nums text-slate-900" dir="ltr" data-testid="snippet-score">{score}</span><span className="text-slate-500" dir="ltr"> / {set.max}</span></p>
          <Textarea rows={2} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("snippets.note")} aria-label={t("snippets.note")} />
          <label className="flex items-center gap-2 text-sm text-slate-700">{t("snippets.extra")}<Input type="number" dir="ltr" value={extra} onChange={(e) => setExtra(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0)} className="!w-20 text-center" /></label>
          <Button className="w-full" title="Ctrl+Shift+C" onClick={() => void copy()}><AppIcon n="copy" /> {t("snippets.copy")}</Button>
          <Button variant="subtle" className="w-full" onClick={reset}><AppIcon n="refresh" /> {t("snippets.next")}</Button>
          <p className="hidden text-xs text-slate-500 sm:block">{t("snippets.keys")}</p>
        </aside>
      </div>
    </Card>
  );
}
