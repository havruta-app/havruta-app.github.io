import "../staff/styles";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Account, type Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { updateWs, useWorkspace, type ItemType, type StaffItem, type StaffSection } from "../staff/workspace";
import type { Question } from "../staff/grading";
import { Alert, Button, Input, Select, Textarea } from "./ui";
import { toast } from "./fx";
import { Markdown } from "./Markdown";
import { AppIcon } from "./ui/AppIcons";

const rid = () => crypto.randomUUID().slice(0, 8);
const TYPES: ItemType[] = ["lecture", "homework", "exam", "link", "text"];
const ICON: Record<ItemType, string> = { lecture: "cap", homework: "clipboard", exam: "flask", link: "link", text: "file" };

/**
 * Staff content editor. Moodle's web services can't create course pages, so these sections live in
 * the staff workspace (shared with the team pack). An exam's questions can become a grading rubric,
 * and an announcement goes to Moodle's own forum, so students get it as usual.
 */
export function StaffEdit({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const ws = useWorkspace(course.id);
  const [title, setTitle] = useState("");
  if (!ws) return null;
  const save = (fn: (s: StaffSection[]) => StaffSection[]) => updateWs(course.id, (w) => { w.sections = fn(w.sections); });

  return (
    <div className="space-y-4" data-tour="staff-edit">
      <Announce course={course} account={account} />
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold"><AppIcon n="puzzle" /> {t("staffEdit.sections")}</h3>
          <form className="ms-auto flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = title.trim(); if (!v) return; void save((s) => [...s, { id: rid(), title: v.slice(0, 80), items: [] }]); setTitle(""); }}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("staffEdit.sectionPh")} aria-label={t("staffEdit.sectionPh")} className="!w-52 !py-1" />
            <Button type="submit" variant="subtle" className="!py-1"><AppIcon n="plus" /> {t("staffEdit.addSection")}</Button>
          </form>
        </div>
        <p className="text-xs text-slate-500">{t("staffEdit.honest")}</p>
        {!ws.sections.length && <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("staffEdit.empty")}</p>}
        {ws.sections.map((sec, si) => (
          <Section key={sec.id} sec={sec} first={si === 0} last={si === ws.sections.length - 1}
            onChange={(n) => void save((s) => s.map((x) => (x.id === sec.id ? n : x)))}
            onMove={(d) => void save((s) => { const a = [...s]; const [x] = a.splice(si, 1); a.splice(si + d, 0, x); return a; })}
            onDelete={() => { if (confirm(t("staffEdit.confirmDelete", { title: sec.title }))) void save((s) => s.filter((x) => x.id !== sec.id)); }}
            courseId={course.id} />
        ))}
      </section>
    </div>
  );
}

function Section({ sec, first, last, onChange, onMove, onDelete, courseId }: { sec: StaffSection; first: boolean; last: boolean; onChange: (s: StaffSection) => void; onMove: (d: number) => void; onDelete: () => void; courseId: string }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState<ItemType | null>(null);
  const setItem = (id: string, p: Partial<StaffItem>) => onChange({ ...sec, items: sec.items.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-2">
        <Input defaultValue={sec.title} onBlur={(e) => onChange({ ...sec, title: e.target.value.trim() || sec.title })} aria-label={t("staffEdit.sectionTitle")} className="!w-auto min-w-0 flex-1 !border-transparent !bg-transparent !px-1 !py-0.5 text-base font-semibold" />
        <button type="button" disabled={first} onClick={() => onMove(-1)} aria-label={t("staffEdit.up")} className="px-1 text-slate-500 disabled:opacity-30"><AppIcon n="chevron" className="rotate-180" /></button>
        <button type="button" disabled={last} onClick={() => onMove(1)} aria-label={t("staffEdit.down")} className="px-1 text-slate-500 disabled:opacity-30"><AppIcon n="chevron" /></button>
        <button type="button" onClick={onDelete} aria-label={t("grading.remove")} className="px-1 text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
      </div>
      <ul className="mt-2 space-y-2">
        {sec.items.map((it) => <Item key={it.id} it={it} courseId={courseId} onChange={(p) => setItem(it.id, p)} onDelete={() => onChange({ ...sec, items: sec.items.filter((x) => x.id !== it.id) })} />)}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {TYPES.map((ty) => <button key={ty} type="button" onClick={() => { setAdding(ty); onChange({ ...sec, items: [...sec.items, { id: rid(), type: ty, title: t(`staffEdit.type.${ty}`), ...(ty === "exam" ? { questions: [{ id: "q1", label: "1", max: 25 }, { id: "q2", label: "2", max: 25 }, { id: "q3", label: "3", max: 25 }, { id: "q4", label: "4", max: 25 }] } : {}) }] }); }}
          className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs hover:bg-slate-200"><AppIcon n="plus" /> <AppIcon n={ICON[ty]} /> {t(`staffEdit.type.${ty}`)}</button>)}
      </div>
      <span className="sr-only" aria-live="polite">{adding ? t("staffEdit.added", { type: t(`staffEdit.type.${adding}`) }) : ""}</span>
    </div>
  );
}

function Item({ it, courseId, onChange, onDelete }: { it: StaffItem; courseId: string; onChange: (p: Partial<StaffItem>) => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const assignments = useAssignments(courseId);
  const qs = it.questions ?? [];
  const setQ = (i: number, p: Partial<Question>) => onChange({ questions: qs.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  async function toRubric(aKey: string) {
    if (!aKey) return;
    await updateWs(courseId, (w) => { w.rubrics[aKey] = { questions: qs.map((q) => ({ ...q })), deductions: w.rubrics[aKey]?.deductions ?? [] }; });
    toast(t("staffEdit.rubricSet"));
  }
  return (
    <li className="rounded-xl bg-slate-50 p-2">
      <div className="flex items-center gap-2">
        <span aria-hidden><AppIcon n={ICON[it.type]} /></span>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="min-w-0 flex-1 truncate text-start text-sm font-medium" dir="auto">{it.title}</button>
        {it.due && <span className="text-[11px] text-slate-500">{new Date(it.due).toLocaleDateString()}</span>}
        {it.type === "homework" && it.group && <span className="pill pill-quiet" role="img" aria-label={t("staffEdit.groupWork")} title={t("staffEdit.groupWork")}><AppIcon n="users" /></span>}
        {it.type === "exam" && <span className="text-[11px] text-slate-500">{t("staffEdit.points", { n: qs.reduce((s, q) => s + q.max, 0) })}</span>}
        <button type="button" onClick={onDelete} aria-label={t("grading.remove")} className="px-1 text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <Input value={it.title} onChange={(e) => onChange({ title: e.target.value })} aria-label={t("staffEdit.itemTitle")} className="!py-1" />
          {(it.type === "link" || it.type === "lecture") && <Input value={it.url ?? ""} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://" aria-label={t("staffEdit.url")} className="!py-1" dir="ltr" />}
          {(it.type === "homework" || it.type === "exam" || it.type === "lecture") && <label className="flex items-center gap-2 text-xs">{t("staffEdit.date")}<Input type="date" value={it.due ? new Date(it.due).toISOString().slice(0, 10) : ""} onChange={(e) => onChange({ due: e.target.value ? new Date(e.target.value).getTime() : undefined })} className="!w-auto !py-1" /></label>}
          {it.type === "homework" && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={!!it.group} onChange={(e) => onChange({ group: e.target.checked })} />{t("staffEdit.groupWork")}</label>}
          <Textarea value={it.body ?? ""} onChange={(e) => onChange({ body: e.target.value })} rows={3} dir="auto" placeholder={t("staffEdit.bodyPh")} aria-label={t("staffEdit.body")} />
          {it.body?.trim() && <div className="rounded-lg bg-white p-2"><Markdown text={it.body} /></div>}
          {it.type === "exam" && (
            <div className="space-y-1">
              <h5 className="text-xs font-semibold text-slate-600">{t("staffEdit.examQuestions")}</h5>
              {qs.map((q, i) => (
                <div key={q.id} className="flex items-center gap-1.5">
                  <Input value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} aria-label={t("grading.qLabel")} className="!py-1 min-w-0 flex-1" />
                  <Input type="number" min={0} value={q.max} onChange={(e) => setQ(i, { max: Math.max(0, Number(e.target.value) || 0) })} aria-label={t("grading.qMax")} className="!w-20 !py-1" />
                  <button type="button" onClick={() => onChange({ questions: qs.filter((_, j) => j !== i) })} aria-label={t("grading.remove")} className="px-1 text-slate-400 hover:text-red-700"><AppIcon n="x" /></button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="subtle" className="!py-1 text-xs" onClick={() => onChange({ questions: [...qs, { id: rid(), label: String(qs.length + 1), max: 10 }] })}><AppIcon n="plus" /> {t("grading.addQuestion")}</Button>
                {!!assignments.length && <label className="flex items-center gap-1 text-xs">{t("staffEdit.useAsRubric")}
                  <Select defaultValue="" onChange={(e) => { void toRubric(e.target.value); e.target.value = ""; }} className="!w-auto !py-0.5 text-xs"><option value="">—</option>{assignments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></label>}
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function useAssignments(courseId: string) {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void db.assignments.where("courseId").equals(courseId).toArray().then(setList); }, [courseId]);
  return list;
}

function Announce({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [forums, setForums] = useState<{ id: number; name: string; type: string }[] | null>(null);
  const [forum, setForum] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (isDemo()) { setForums([{ id: 1, name: t("staffEdit.newsForum"), type: "news" }]); setForum(1); return; }
    if (!account) return;
    void import("../moodle/sync").then(({ clientFor }) => clientFor(account)).then((c) => c.forumsByCourses([course.moodleId]))
      .then((f) => { const list = f.filter((x) => x.course === course.moodleId); setForums(list); setForum((list.find((x) => x.type === "news") ?? list[0])?.id ?? 0); })
      .catch(() => setForums([]));
  }, [account, course.moodleId, t]);

  async function post() {
    setConfirm(false); setBusy(true);
    try {
      const html = body.trim().split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`).join("");
      if (!isDemo()) {
        const { clientFor } = await import("../moodle/sync");
        await (await clientFor(account!)).addDiscussion(forum, subject.trim(), html);
      } else {
        const now = Math.floor(Date.now() / 1000);
        await db.discussions.put({ id: `${course.id}:demo-${now}`, courseId: course.id, forumId: forum, forumName: t("staffEdit.newsForum"), kind: "announcement", discussionId: now, subject: subject.trim(), message: html, author: t("staffTeam.me"), created: now, modified: now } as never);
      }
      toast(isDemo() ? t("staffEdit.postedDemo") : t("staffEdit.posted"), 3500);
      setSubject(""); setBody("");
    } catch (e) { toast(`${t("staffEdit.postFailed")} ${(e as Error).message}`, 5000); }
    finally { setBusy(false); }
  }

  return (
    <section className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
      <h3 className="font-semibold"><AppIcon n="megaphone" /> {t("staffEdit.announce")}</h3>
      {forums && !forums.length ? <div className="mt-2"><Alert tone="info">{t("staffEdit.noForums")}</Alert></div> : (
        <div className="mt-2 space-y-2">
          {forums && forums.length > 1 && <Select value={forum} onChange={(e) => setForum(Number(e.target.value))} aria-label={t("staffEdit.forum")} className="!py-1">{forums.map((f) => <option key={f.id} value={f.id}>{f.name}{f.type === "news" ? ` (${t("forums.f.announcement")})` : ""}</option>)}</Select>}
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t("staffEdit.subject")} aria-label={t("staffEdit.subject")} dir="auto" />
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder={t("staffEdit.message")} aria-label={t("staffEdit.message")} dir="auto" />
          <Button onClick={() => setConfirm(true)} disabled={busy || !subject.trim() || !body.trim() || !forum}>{busy ? t("staffEdit.posting") : <><AppIcon n="megaphone" /> {t("staffEdit.post")}</>}</Button>
          {confirm && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm">
              <p>{t("staffEdit.confirm")}</p>
              <div className="mt-2 flex gap-2"><Button variant="subtle" onClick={() => setConfirm(false)}>{t("grading.cancel")}</Button><Button onClick={() => void post()}>{t("staffEdit.confirmPost")}</Button></div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
