import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV, type Account, type Course } from "../db/db";
import { defaultRanges, gradingUnits, nextStatus, ownerMap, progressByTa, type Split, type StaffTask, type Sub } from "../staff/grading";
import { DEFAULT_RUBRIC, loadSubs, makePack, mergePack, updateWs, useWorkspace } from "../staff/workspace";
import { createGroup } from "../social/groups";
import { go } from "./hooks";
import { Alert, Button, Input, Select } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

const rid = () => crypto.randomUUID().slice(0, 8);

export function StaffTeam({ course, account }: { course: Course; account?: Account }) {
  const { t, i18n } = useTranslation();
  const ws = useWorkspace(course.id);
  const assignments = useLiveQuery(() => db.assignments.where("courseId").equals(course.id).toArray(), [course.id]) ?? [];
  const contacts = useLiveQuery(() => getKV<{ name: string; role?: string }[]>(`staff.contacts.${course.id}`, []), [course.id]) ?? [];
  const [name, setName] = useState("");
  const [aid, setAid] = useState("");
  const a = assignments.find((x) => x.id === aid) ?? assignments[0];
  const [subs, setSubs] = useState<Sub[]>([]);
  const [task, setTask] = useState({ title: "", assignee: "", due: "" });
  const [msg, setMsg] = useState("");
  const [withGrades, setWithGrades] = useState(false);

  useEffect(() => { if (a) loadSubs(account, a).then((r) => setSubs(r.subs)).catch(() => setSubs([])); }, [a?.id, account]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggestions = useMemo(() => contacts.map((c) => c.name).filter((n) => n && !ws?.team.some((x) => x.name === n)), [contacts, ws]);
  if (!ws) return null;
  const me = ws.me ?? ws.team[0]?.id;
  const meName = ws.team.find((x) => x.id === me)?.name ?? t("staffTeam.me");
  const split: Split = (a && ws.splits[a.id]) || { mode: "none" };
  const rubric = (a && ws.rubrics[a.id]) || DEFAULT_RUBRIC;
  const tas = ws.team.map((x) => x.id);
  const prog = a ? progressByTa(split, subs, ws.grades[a.id] ?? {}, rubric, tas) : {};
  const owner = ownerMap(split, subs);
  const units = gradingUnits(subs);

  const addTa = (n: string) => { const v = n.trim(); if (!v) return; void updateWs(course.id, (w) => { w.team.push({ id: rid(), name: v.slice(0, 60) }); if (!w.me) w.me = w.team[0].id; }); setName(""); };
  const setSplit = (s: Split) => a && void updateWs(course.id, (w) => { w.splits[a.id] = s; });

  async function exportPack() {
    const pack = makePack(ws!, course.courseKey, withGrades);
    const { downloadJSON } = await import("../backup/localFile");
    downloadJSON(`havruta-staff-${course.shortname || "course"}.json`.replace(/[\\/:*?"<>|]+/g, "_"), pack);
  }
  async function importPack(f: File) {
    try { const p = JSON.parse(await f.text()); await updateWs(course.id, (w) => mergePack(w, p)); toast(t("staffTeam.imported")); }
    catch { toast(t("staffTeam.badPack"), 4000); }
  }
  async function staffGroup() {
    const g = await createGroup(t("staffTeam.groupName", { course: course.fullname }).slice(0, 80), course.courseHash, false);
    void g; go("groups");
    toast(t("staffTeam.groupMade"));
  }

  return (
    <div className="space-y-4" data-tour="staff-team">
      <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
        <h3 className="font-semibold"><AppIcon n="users" /> {t("staffTeam.roster")}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ws.team.map((x) => (
            <span key={x.id} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm ring-1 ${x.id === me ? "bg-brand-50 ring-brand-300" : "bg-white ring-slate-200"}`}>
              {x.name}{x.id === me && <span className="text-[11px] text-brand-700">({t("staffTeam.me")})</span>}
              <button type="button" aria-label={t("grading.remove")} onClick={() => void updateWs(course.id, (w) => { w.team = w.team.filter((y) => y.id !== x.id); if (w.me === x.id) w.me = w.team[0]?.id; })} className="text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
            </span>
          ))}
          {!ws.team.length && <span className="text-sm text-slate-500">{t("staffTeam.noTeam")}</span>}
        </div>
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); addTa(name); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("staffTeam.namePh")} aria-label={t("staffTeam.namePh")} className="!w-56 !py-1" list="staff-suggest" />
          <datalist id="staff-suggest">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
          <Button type="submit" variant="subtle" className="!py-1" aria-label={t("staffTeam.add")} title={t("staffTeam.add")}><AppIcon n="plus" /> {t("staffTeam.add")}</Button>
          {ws.team.length > 1 && <label className="ms-auto flex items-center gap-1 text-xs">{t("staffTeam.iAm")}
            <Select value={me} onChange={(e) => void updateWs(course.id, (w) => { w.me = e.target.value; })} className="!w-auto !py-1">{ws.team.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>}
        </form>
      </section>

      {a && ws.team.length > 0 && (
        <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold"><AppIcon n="scale" /> {t("staffTeam.split")}</h3>
            <Select value={a.id} onChange={(e) => setAid(e.target.value)} className="!w-auto min-w-0 flex-1 !py-1 sm:max-w-xs" aria-label={t("grading.assignment")}>{assignments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("staffTeam.split")}>
            {(["none", "equal", "ranges", "questions"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={split.mode === m}
                onClick={() => setSplit(m === "none" ? { mode: "none" } : m === "equal" ? { mode: "equal", tas } : m === "ranges" ? { mode: "ranges", ranges: defaultRanges(units.length, tas) } : { mode: "questions", byQuestion: Object.fromEntries(rubric.questions.map((q, i) => [q.id, tas[i % tas.length]])) })}
                className={`rounded-full px-3 py-1 text-xs ${split.mode === m ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{t(`staffTeam.mode.${m}`)}</button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">{t(`staffTeam.modeHint.${split.mode}`)}</p>
          {split.mode === "questions" && (
            <div className="mt-2 flex flex-wrap gap-2">
              {rubric.questions.map((q) => (
                <label key={q.id} className="flex items-center gap-1 text-xs">{q.label}
                  <Select value={split.byQuestion[q.id] ?? ""} onChange={(e) => setSplit({ mode: "questions", byQuestion: { ...split.byQuestion, [q.id]: e.target.value } })} className="!w-auto !py-0.5 text-xs">
                    {ws.team.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>
              ))}
            </div>
          )}
          {split.mode === "ranges" && (
            <div className="mt-2 space-y-1.5">
              <p className="text-xs text-slate-500">{t("staffTeam.rangeCount", { count: units.length })}</p>
              {split.ranges.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Select value={r.ta} aria-label={t("staffTeam.assignee")} onChange={(e) => setSplit({ mode: "ranges", ranges: split.ranges.map((x, j) => (j === i ? { ...x, ta: e.target.value } : x)) })} className="!w-auto !py-0.5 text-xs">
                    {ws.team.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                  <span>{t("staffTeam.from")}</span>
                  <Input type="number" min={1} max={units.length} value={r.from} aria-label={t("staffTeam.from")} onChange={(e) => setSplit({ mode: "ranges", ranges: split.ranges.map((x, j) => (j === i ? { ...x, from: Math.max(1, Number(e.target.value) || 1) } : x)) })} className="!w-20 !py-0.5 text-xs" />
                  <span>{t("staffTeam.to")}</span>
                  <Input type="number" min={1} max={units.length} value={r.to} aria-label={t("staffTeam.to")} onChange={(e) => setSplit({ mode: "ranges", ranges: split.ranges.map((x, j) => (j === i ? { ...x, to: Math.max(0, Number(e.target.value) || 0) } : x)) })} className="!w-20 !py-0.5 text-xs" />
                  <span className="min-w-0 truncate text-slate-500">{units[r.from - 1]?.name ?? "—"} … {units[r.to - 1]?.name ?? "—"}</span>
                  <button type="button" aria-label={t("grading.remove")} onClick={() => setSplit({ mode: "ranges", ranges: split.ranges.filter((_, j) => j !== i) })} className="text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" className="!px-2 !py-0.5 text-xs" onClick={() => setSplit({ mode: "ranges", ranges: [...split.ranges, { ta: tas[0], from: 1, to: units.length }] })}><AppIcon n="plus" /> {t("staffTeam.addRange")}</Button>
                <Button variant="ghost" className="!px-2 !py-0.5 text-xs" onClick={() => setSplit({ mode: "ranges", ranges: defaultRanges(units.length, tas) })}><AppIcon n="undo" /> {t("staffTeam.evenRanges")}</Button>
              </div>
              {units.length > 0 && units.some((_, i) => !split.ranges.some((r) => i + 1 >= r.from && i + 1 <= r.to)) && <p className="text-xs text-amber-700"><AppIcon n="alert" /> {t("staffTeam.uncovered")}</p>}
            </div>
          )}
          {split.mode !== "none" && assignments.length > 1 && (
            <Button variant="subtle" className="mt-2 !py-1 text-xs" onClick={() => {
              void updateWs(course.id, (w) => { for (const x of assignments) w.splits[x.id] = split.mode === "questions" ? { mode: "equal", tas } : JSON.parse(JSON.stringify(split)); });
              toast(t("staffTeam.appliedAll", { count: assignments.length }));
            }}><AppIcon n="book" /> {t("staffTeam.applyAll")}</Button>
          )}
          {split.mode !== "none" && (
            <ul className="mt-3 space-y-1.5">
              {ws.team.map((x) => { const p = prog[x.id] ?? { assigned: 0, done: 0 }; return (
                <li key={x.id} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm">
                  <span className="truncate">{x.name}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${p.assigned ? (p.done / p.assigned) * 100 : 0}%` }} /></span>
                  <span className="text-xs text-slate-600"><bdi dir="ltr">{p.done}/{p.assigned}</bdi></span>
                </li>); })}
            </ul>
          )}
          {(split.mode === "equal" || split.mode === "ranges") && !!subs.length && <details className="mt-2 text-xs"><summary className="cursor-pointer text-brand-700">{t("staffTeam.showWho")}</summary>
            <ul className="mt-1 columns-2 gap-4">{subs.filter((s) => owner[s.userid]).map((s) => <li key={s.userid} className="truncate">{s.name} → {ws.team.find((x) => x.id === owner[s.userid])?.name}</li>)}</ul></details>}
        </section>
      )}

      <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
        <h3 className="font-semibold"><AppIcon n="checkCircle" /> {t("staffTeam.tasks")}</h3>
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (!task.title.trim()) return; const nt: StaffTask = { id: rid(), title: task.title.trim().slice(0, 140), assignee: task.assignee || undefined, due: task.due ? new Date(task.due).getTime() : undefined, status: "todo", createdAt: Date.now() }; void updateWs(course.id, (w) => { w.tasks.push(nt); }); setTask({ title: "", assignee: "", due: "" }); }}>
          <Input value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} placeholder={t("staffTeam.taskPh")} aria-label={t("staffTeam.taskPh")} className="!w-full !py-1 sm:!w-auto sm:min-w-0 sm:flex-1" />
          <Select value={task.assignee} onChange={(e) => setTask({ ...task, assignee: e.target.value })} aria-label={t("staffTeam.assignee")} className="!w-auto !py-1"><option value="">{t("staffTeam.anyone")}</option>{ws.team.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
          <Input type="date" value={task.due} onChange={(e) => setTask({ ...task, due: e.target.value })} aria-label={t("staffTeam.due")} className="!w-auto !py-1" />
          <Button type="submit" variant="subtle" className="!py-1" aria-label={t("staffTeam.add")} title={t("staffTeam.add")}><AppIcon n="plus" /></Button>
        </form>
        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
          {(["todo", "doing", "done"] as const).map((st) => (
            <div key={st} className="min-w-0 rounded-xl bg-slate-50 p-2">
              <h4 className="mb-1 text-xs font-semibold text-slate-600">{t(`staffTeam.status.${st}`)} · {ws.tasks.filter((x) => x.status === st).length}</h4>
              <ul className="space-y-1">
                {ws.tasks.filter((x) => x.status === st).map((x) => (
                  <li key={x.id} className="flex items-start gap-2 rounded-lg bg-white p-2 text-sm ring-1 ring-slate-200">
                    <button type="button" onClick={() => void updateWs(course.id, (w) => { w.tasks = w.tasks.map((y) => (y.id === x.id ? { ...y, status: nextStatus(y.status) } : y)); })} aria-label={t("staffTeam.advance")} title={t("staffTeam.advance")} className="mt-0.5 shrink-0">{st === "done" ? <AppIcon n="checkCircle" /> : st === "doing" ? <AppIcon n="refresh" /> : <AppIcon n="circle" />}</button>
                    <span className="min-w-0 flex-1"><span className={`block ${st === "done" ? "text-slate-400 line-through" : ""}`} dir="auto">{x.title}</span>
                      <span className="block text-[11px] text-slate-500">{x.assignee ? ws.team.find((y) => y.id === x.assignee)?.name ?? "" : t("staffTeam.anyone")}{x.due ? ` · ${new Date(x.due).toLocaleDateString(i18n.language)}` : ""}</span></span>
                    <button type="button" aria-label={t("grading.remove")} onClick={() => void updateWs(course.id, (w) => { w.tasks = w.tasks.filter((y) => y.id !== x.id); })} className="text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
        <h3 className="font-semibold"><AppIcon n="chat" /> {t("staffTeam.feed")}</h3>
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
          {ws.feed.slice(-50).map((m) => <li key={m.id} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm"><b className="text-xs">{m.by}</b> <span className="text-[11px] text-slate-500">{new Date(m.at).toLocaleString(i18n.language)}</span><p dir="auto">{m.text}</p></li>)}
          {!ws.feed.length && <li className="text-xs text-slate-500">{t("staffTeam.feedEmpty")}</li>}
        </ul>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = msg.trim(); if (!v) return; void updateWs(course.id, (w) => { w.feed.push({ id: rid(), by: meName, text: v.slice(0, 1000), at: Date.now() }); }); setMsg(""); }}>
          <Input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={t("staffTeam.feedPh")} aria-label={t("staffTeam.feedPh")} className="min-w-0 flex-1 !py-1" />
          <Button type="submit" variant="subtle" className="!py-1">{t("staffTeam.send")}</Button>
        </form>
        <p className="mt-2 text-xs text-slate-500">{t("staffTeam.feedNote")} <button type="button" onClick={() => void staffGroup()} className="text-brand-700 hover:underline"><AppIcon n="lock" /> {t("staffTeam.openGroup")}</button></p>
      </section>

      <section className="rounded-2xl bg-slate-50 p-3">
        <h3 className="font-semibold"><AppIcon n="box" /> {t("staffTeam.pack")}</h3>
        <p className="mt-0.5 text-xs text-slate-600">{t("staffTeam.packText")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="subtle" onClick={() => void exportPack()}><AppIcon n="download" /> {t("staffTeam.export")}</Button>
          <label className="cursor-pointer rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200 hover:bg-slate-100"><AppIcon n="upload" /> {t("staffTeam.import")}
            <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importPack(f); }} /></label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={withGrades} onChange={(e) => setWithGrades(e.target.checked)} />{t("staffTeam.withGrades")}</label>
        </div>
        {withGrades && <div className="mt-2"><Alert tone="warn">{t("staffTeam.gradesWarn")}</Alert></div>}
      </section>
    </div>
  );
}
