/** The reserve-duty dossier (#/miluim). Everything here is sealed with the vault key and stays on this device. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Course } from "../db/db";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { courseFinal, transcript, type CourseMeta } from "../grades/calc";
import { degreeOf, inDegree } from "../grades/degrees";
import { useDegrees } from "../grades/degreeStore";
import { dueBetween, OVERRIDES_KEY, type DueItem } from "../reminders";
import { staffOf } from "../courses/staff";
import { Alert, Button, Card, Input, Select, Textarea, PageTitle } from "../components/ui";
import { toast } from "../components/fx";
import { useAllQuotaRules } from "../components/useQuota";
import { useAllModels } from "../components/useScheme";
import { finalOf } from "../grades/scheme";
import { addCatchUp, addDays, dayStart, daysOf, DOSSIER_KEY, EMPTY, extendAll, impact, loadDossier, mailto, saveDossier, serviceDays, staffMail, validPeriod, type Dossier, type Missed } from "../miluim/dossier";
import { AppIcon } from "../components/ui/AppIcons";

export default function MiluimPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "he";
  const prefs = useCoursePrefs();
  const [d, setD] = useState<Dossier | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  useEffect(() => { void loadDossier().then(setD, () => setLoadErr(true)); }, []);
  const latest = useRef<Dossier | null>(null);
  if (d) latest.current = d;
  const save = (patch: Partial<Dossier>) => {
    const next = { ...(latest.current ?? EMPTY), ...patch };
    latest.current = next; setD(next);
    saveDossier(next).catch(() => toast(t("miluim.saveFailed")));
  };

  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [note, setNote] = useState("");
  const courses = useLiveQuery(() => db.courses.filter((c) => c.role !== "staff").toArray(), []);
  const classes = useLiveQuery(() => db.classes.toArray(), []);
  const catchup = useLiveQuery(async () => new Set((await db.plannerItems.toArray()).filter((p) => !p.deleted && p.id.startsWith("catchup:")).map((p) => p.id.slice(8))), []) ?? new Set<string>();
  const overrides = useLiveQuery(() => getKV(OVERRIDES_KEY, {}), []);
  const [items, setItems] = useState<DueItem[]>([]);
  const periods = useMemo(() => (d?.periods ?? []).filter(validPeriod), [d]);
  useEffect(() => {
    if (!periods.length) { setItems([]); return; }
    let live = true;
    const a = Math.min(...periods.map((p) => dayStart(p.from).getTime())) / 1000;
    const z = Math.max(...periods.map((p) => dayStart(addDays(p.to, (d?.buffer ?? 7) + 1)).getTime())) / 1000;
    // Items already extended sit later than the period: look further ahead and let impact() use the original date.
    void dueBetween(a, z + 400 * 86400, true, { past: true }).then((l) => { if (live) setItems(l); });
    return () => { live = false; };
  }, [periods, d?.buffer, overrides]);

  const mine = useMemo(() => new Map((courses ?? []).map((c) => [c.id, c])), [courses]);
  const hit = useMemo(() => {
    const r = impact({ periods, buffer: d?.buffer ?? 7 }, classes ?? [], items);
    const ok = (id?: string) => !id || !courses || mine.has(id); // not lessons and dates of courses I teach
    return { missed: r.missed.filter((m) => ok(m.slot.courseId)), tasks: r.tasks.filter((x) => ok(x.courseId)), exams: r.exams.filter((x) => ok(x.courseId)) };
  }, [periods, d?.buffer, classes, items, mine, courses]);

  const total = serviceDays(periods);
  const [shift, setShift] = useState<number | null>(null);
  const days = shift ?? Math.max(1, Math.min(120, total));
  const fmt = (x: number | Date) => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { weekday: "short", day: "numeric", month: "numeric" }).format(x);
  const name = (id?: string, fallback = "") => { const c = id ? mine.get(id) : undefined; return c ? courseName(c, prefs) : fallback; };
  const lessonName = (m: Missed) => `${t(`cal.kinds.${m.slot.kind}`, { defaultValue: "" })} ${name(m.slot.courseId, m.slot.title)}`.trim();
  const lastDay = periods.length ? periods.map((p) => p.to).sort().at(-1)! : "";
  const add = async (list: Missed[]) => {
    const n = await addCatchUp(list, (m) => t("miluim.catchTitle", { what: lessonName(m), date: fmt(dayStart(m.date)) }), lastDay);
    toast(n ? t("miluim.catchAdded", { count: n }) : t("miluim.catchAlready"));
  };
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const affected = [...new Set([...hit.missed.map((m) => m.slot.courseId ?? ""), ...hit.tasks.map((x) => x.courseId), ...hit.exams.map((x) => x.courseId)])].map((id) => mine.get(id)).filter((c): c is Course => !!c);

  if (loadErr) return (
    <div className="space-y-3">
      <Alert tone="error">{t("miluim.loadFailed")}</Alert>
      <Button variant="ghost" onClick={() => { if (confirm(t("miluim.restartQ"))) void db.kv.delete(DOSSIER_KEY).then(() => { setD(EMPTY); setLoadErr(false); }); }}>{t("miluim.restart")}</Button>
    </div>
  );
  if (!d) return null;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <PageTitle n="medal" tone="amber">{t("miluim.title")}</PageTitle>
        <p className="mt-1 text-sm text-slate-600">{t("miluim.intro")}</p>
        <p className="mt-1 text-xs text-slate-500"><AppIcon n="lock" /> {t("miluim.privacy")}</p>
      </div>

      <Card className="space-y-3">
        <h2 className="font-semibold"><AppIcon n="calendar" /> {t("miluim.periods")}</h2>
        {d.periods.length > 0 && (
          <ul className="space-y-2">
            {d.periods.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1"><b>{fmt(dayStart(p.from))} – {fmt(dayStart(p.to))}</b> <span className="text-slate-500">· {t("miluim.days", { count: daysOf(p) })}</span>{p.note && <span className="block text-xs text-slate-500">{p.note}</span>}</span>
                <button type="button" aria-label={t("miluim.remove")} className="rounded-lg px-2 py-1 text-red-700 hover:bg-red-50" onClick={() => save({ periods: d.periods.filter((x) => x.id !== p.id) })}><AppIcon n="x" /></button>
              </li>
            ))}
          </ul>
        )}
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (!validPeriod({ from, to })) return; save({ periods: [...d.periods, { id: crypto.randomUUID(), from, to, note: note.trim().slice(0, 200) || undefined }].sort((a, b) => a.from.localeCompare(b.from)) }); setFrom(""); setTo(""); setNote(""); }}>
          <label className="text-sm">{t("miluim.from")}<Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); }} required /></label>
          <label className="text-sm">{t("miluim.to")}<Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} required /></label>
          <label className="text-sm sm:col-span-2">{t("miluim.note")}<Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
          <Button type="submit" disabled={!validPeriod({ from, to })}><AppIcon n="plus" /> {t("miluim.addPeriod")}</Button>
        </form>
        <label className="flex flex-wrap items-center gap-2 text-sm">{t("miluim.buffer")}
          <Input type="number" min={0} max={60} value={d.buffer} onChange={(e) => save({ buffer: Math.max(0, Math.min(60, Math.floor(Number(e.target.value)) || 0)) })} className="!w-20 text-center" />
        </label>
      </Card>

      {periods.length > 0 && <>
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex-1 font-semibold"><AppIcon n="mic" /> {t("miluim.missed", { count: hit.missed.length })}</h2>
            {hit.missed.some((m) => !catchup.has(m.id)) && <Button variant="subtle" onClick={() => void add(hit.missed)}><AppIcon n="plus" /> {t("miluim.catchAll")}</Button>}
          </div>
          {!hit.missed.length ? <p className="text-sm text-slate-500">{t("miluim.noMissed")}</p> : (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {hit.missed.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="min-w-0 flex-1 basis-40">{lessonName(m)}<span className="block text-xs text-slate-500">{fmt(dayStart(m.date))} · <bdi dir="ltr">{m.slot.start}–{m.slot.end}</bdi></span></span>
                  {m.slot.courseId && mine.has(m.slot.courseId) && <a href={`#/course/${encodeURIComponent(m.slot.courseId)}?tab=recordings`} className="act"><AppIcon n="video" /> {t("miluim.recordings")}</a>}
                  {catchup.has(m.id) ? <span className="text-xs text-emerald-700"><AppIcon n="check" /> {t("miluim.inQueue")}</span> : <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => void add([m])}><AppIcon n="plus" /> {t("miluim.catch")}</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold"><AppIcon n="clipboard" /> {t("miluim.tasks", { count: hit.tasks.length })}</h2>
          {!hit.tasks.length ? <p className="text-sm text-slate-500">{t("miluim.noTasks")}</p> : <>
            <ul className="divide-y divide-slate-100">
              {hit.tasks.map((x) => (
                <li key={x.id} className="py-2 text-sm">{x.name}<span className="block text-xs text-slate-500">{name(x.courseId, x.courseName)} · {x.originalDue ? <><s>{fmt(x.originalDue * 1000)}</s> <b className="text-emerald-700">{fmt(x.due * 1000)}</b></> : fmt(x.due * 1000)}</span></li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm">
              <label className="flex items-center gap-2">{t("miluim.shiftBy")}<Input type="number" min={1} max={120} value={days} onChange={(e) => setShift(Math.max(1, Math.min(120, Math.floor(Number(e.target.value)) || 1)))} className="!w-20 text-center" /></label>
              <Button onClick={async () => { const n = await extendAll(hit.tasks, days); toast(n ? t("miluim.shifted", { count: n }) : t("miluim.shiftedNone")); }}>{t("miluim.shiftAll")}</Button>
              <p className="w-full text-xs text-slate-500">{t("miluim.shiftNote")}</p>
            </div>
          </>}
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold"><AppIcon n="pencil" /> {t("miluim.exams", { count: hit.exams.length })}</h2>
          {!hit.exams.length ? <p className="text-sm text-slate-500">{t("miluim.noExams")}</p> : (
            <ul className="divide-y divide-slate-100">
              {hit.exams.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="min-w-0 flex-1 basis-40">{x.name}<span className="block text-xs text-slate-500">{fmt(x.due * 1000)}</span></span>
                  <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={d.moedC.includes(x.id)} onChange={() => save({ moedC: toggle(d.moedC, x.id) })} />{t("miluim.moedC")}</label>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500">{t("miluim.rights")}</p>
        </Card>

        <BinaryPass d={d} courses={courses ?? []} onToggle={(id) => save({ binary: toggle(d.binary, id) })} />
        {affected.length > 0 && <StaffMailCard courses={affected} d={d} hit={hit} days={days} lang={lang} />}
      </>}
    </div>
  );
}

/** Binary pass: what the degree average becomes if some courses count as "pass" instead of a grade. */
function BinaryPass({ d, courses, onToggle }: { d: Dossier; courses: Course[]; onToggle: (id: string) => void }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const rules = useAllQuotaRules(), models = useAllModels();
  const { tracks } = useDegrees();
  const grades = useLiveQuery(() => db.grades.toArray(), []) ?? [];
  const meta = useLiveQuery(() => getKV<Record<string, CourseMeta>>("grades.meta", {}), []) ?? {};
  const manual = useLiveQuery(() => getKV<{ credits: number; grade: number | null; degreeId?: string }[]>("grades.manual", []), []) ?? [];
  const rows = courses.map((c) => ({ c, credits: meta[c.id]?.credits ?? 0, final: finalOf(meta[c.id] ?? {}, grades.filter((g) => g.courseId === c.id), rules[c.id], models[c.id]).res })).filter((r) => r.final.inAverage && r.credits > 0);
  if (!rows.length) return null;
  // One average per degree: a course from another degree never moves this one's.
  const chosen = rows.filter((r) => d.binary.includes(r.c.id));
  const sums = (tracks.length ? tracks : [undefined]).map((d) => {
    const mine = d ? rows.filter((r) => degreeOf(r.c, tracks) === d.id) : rows, extra = (d ? inDegree(manual, tracks, d.id) : manual).map((m) => ({ final: courseFinal({ manual: m.grade }, null), credits: m.credits }));
    return { name: d?.name, courses: mine.length, picked: mine.some((r) => chosen.includes(r)), now: transcript([...mine, ...extra]).average, after: transcript([...mine.map((r) => (chosen.includes(r) ? { ...r, final: courseFinal({ outcome: "pass" }, null) } : r)), ...extra]).average };
  }).filter((x) => x.courses);
  const f = (n: number | null) => (n === null ? "–" : n.toFixed(2));
  return (
    <Card className="space-y-3">
      <div><h2 className="font-semibold"><AppIcon n="checkCircle" /> {t("miluim.binary")}</h2><p className="text-xs text-slate-500">{t("miluim.binaryHint")}</p></div>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.c.id}><label className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-slate-50">
            <input type="checkbox" checked={d.binary.includes(r.c.id)} onChange={() => onToggle(r.c.id)} />
            <span className="min-w-0 flex-1">{courseName(r.c, prefs)}</span><span className="tabular-nums text-slate-600">{r.final.grade!.toFixed(0)}</span>
          </label></li>
        ))}
      </ul>
      <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm" role="status" data-binary>{sums.map((x) => <p key={x.name ?? "one"}>{t("miluim.gpa")}{x.name && ` · ${x.name}`} <b className="tabular-nums">{f(x.now)}</b>{x.picked && <> ← <b className={`tabular-nums ${(x.after ?? 0) >= (x.now ?? 0) ? "text-emerald-700" : "text-red-700"}`}>{f(x.after)}</b></>}</p>)}</div>
      {chosen.length > 0 && <Button variant="subtle" onClick={async () => {
        const all = await getKV<Record<string, CourseMeta>>("grades.meta", {});
        for (const r of chosen) all[r.c.id] = { ...all[r.c.id], outcome: "pass" };
        await setKV("grades.meta", all); toast(t("miluim.binaryApplied"));
      }}>{t("miluim.binaryApply")}</Button>}
    </Card>
  );
}

function StaffMailCard({ courses, d, hit, days, lang }: { courses: Course[]; d: Dossier; hit: { tasks: DueItem[]; exams: DueItem[] }; days: number; lang: "he" | "en" }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const [pick, setPick] = useState(courses[0].id);
  const course = courses.find((c) => c.id === pick) ?? courses[0];
  const [mailLang, setMailLang] = useState(lang);
  const staff = (useLiveQuery(() => staffOf(course.id), [course.id]) ?? []).filter((s) => s.email);
  const [to, setTo] = useState<string[] | null>(null);
  const account = useLiveQuery(() => db.accounts.get(course.accountId), [course.accountId]);
  const tasks = hit.tasks.filter((x) => x.courseId === course.id), exams = hit.exams.filter((x) => x.courseId === course.id);
  const [ask, setAsk] = useState<{ extension?: boolean; moedC?: boolean; exemption?: boolean } | null>(null);
  const asks = ask ?? { extension: tasks.length > 0, moedC: exams.some((x) => d.moedC.includes(x.id)), exemption: false };
  const chosen = to ?? staff.slice(0, 1).map((s) => s.email!);
  const orig = (x: DueItem) => ({ name: x.name, due: x.originalDue ?? x.due });
  const made = staffMail({ lang: mailLang, staff: chosen.length === 1 ? staff.find((s) => s.email === chosen[0])?.name : undefined, course: { fullname: courseName(course, prefs), courseCode: course.courseCode }, student: account?.fullname ?? "", periods: d.periods, tasks: tasks.map(orig), exams: exams.map(orig), ask: asks, days });
  const [body, setBody] = useState<string | null>(null);
  // A new choice writes the letter again; edits stay until then.
  useEffect(() => setBody(null), [made.body]);
  const text = body ?? made.body;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="mail" /> {t("miluim.mail")}</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Select aria-label={t("miluim.course")} value={course.id} onChange={(e) => { setPick(e.target.value); setTo(null); setAsk(null); }}>{courses.map((c) => <option key={c.id} value={c.id}>{courseName(c, prefs)}</option>)}</Select>
        <Select aria-label={t("miluim.mailLang")} value={mailLang} onChange={(e) => setMailLang(e.target.value as "he" | "en")}><option value="he">עברית</option><option value="en">English</option></Select>
      </div>
      {staff.length > 0 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {staff.map((s) => <label key={s.email} className="flex items-center gap-1.5"><input type="checkbox" checked={chosen.includes(s.email!)} onChange={() => setTo(chosen.includes(s.email!) ? chosen.filter((x) => x !== s.email) : [...chosen, s.email!])} />{s.name}</label>)}
        </div>
      ) : <p className="text-xs text-slate-500">{t("miluim.noStaff")}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {(["extension", "moedC", "exemption"] as const).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={!!asks[k]} onChange={() => setAsk({ ...asks, [k]: !asks[k] })} />{t(`miluim.ask.${k}`)}</label>)}
      </div>
      <Textarea rows={12} dir={mailLang === "he" ? "rtl" : "ltr"} aria-label={t("miluim.mailBody")} value={text} onChange={(e) => setBody(e.target.value)} />
      <Alert tone="warn"><AppIcon n="clip" /> {t("miluim.form3010")}</Alert>
      <div className="flex flex-wrap gap-2">
        <a href={mailto(chosen, made.subject, text)} className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-3.5 text-sm font-medium text-white hover:bg-brand-800"><AppIcon n="mail" /> {t("miluim.openMail")}</a>
        <Button variant="subtle" onClick={async () => { try { await navigator.clipboard.writeText(text); toast(t("miluim.copied")); } catch { toast(t("miluim.copyFailed")); } }}><AppIcon n="copy" /> {t("miluim.copy")}</Button>
      </div>
    </Card>
  );
}
