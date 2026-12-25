import { usePane } from "../workspace/pane";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { llmErrorText } from "../llm/errorText";
import { loadAllLanguages } from "../i18n";
import { useTranslation } from "react-i18next";
import { db, type Account, type Course } from "../db/db";
import { clientFor } from "../moodle/sync";
import { estimateChatCost, streamChat } from "../llm/client";
import { histogram } from "../grades/calc";
import { scrubPII, splitQuestions } from "../staff/pii";
import { loadClassItems, noPermission, type ClassGrades } from "../staff/classGrades";
import { useRam } from "../staff/ram";
import { LoadedAt } from "./LoadedAt";
import { parseGradeColumn, summarize } from "../staff/stats";
import { makeSlots, officeHoursIcs, type OfficeHoursPlan } from "../staff/officeHours";
import { downloadIcs } from "../reminders";
import { downloadText } from "../lib/csv";
import { Markdown } from "./Markdown";
import { Alert, Button, Card, Input, Textarea } from "./ui";
import { CourseTabs } from "./CourseTabs";
import { AppIcon } from "./ui/AppIcons";

type Tool = "grading" | "team" | "edit" | "health" | "faq" | "hours" | "factor" | "snippets" | "queue" | "pulse" | "preflight";
const StaffGrading = lazy(() => import("./StaffGrading").then((m) => ({ default: m.StaffGrading })));
const StaffTeam = lazy(() => import("./StaffTeam").then((m) => ({ default: m.StaffTeam })));
const StaffEdit = lazy(() => import("./StaffEdit").then((m) => ({ default: m.StaffEdit })));

const FactorLab = lazy(() => import("./FactorLab"));
const Snippets = lazy(() => import("./Snippets"));
const QueueHost = lazy(() => import("./LiveHost").then((m) => ({ default: m.QueueHost })));
const PulseHost = lazy(() => import("./LiveHost").then((m) => ({ default: m.PulseHost })));
const Preflight = lazy(() => import("./Preflight"));

/** Tools for teaching staff in one course. Shown only when Moodle says you teach it. */
export function StaffTools({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const pane = usePane();
  const asked = () => new URLSearchParams(pane.hash().split("?")[1]).get("tool") as Tool | null;
  const [tool, setTool] = useState<Tool>(() => asked() || "grading");
  const [opened, setOpened] = useState<{ queue?: boolean; pulse?: boolean }>({});
  useEffect(() => { if (tool === "queue" || tool === "pulse") setOpened((o) => (o[tool] ? o : { ...o, [tool]: true })); }, [tool]);
  // A link to another tool while this page is already open.
  useEffect(() => {
    const h = () => { const x = asked(); if (x) setTool(x); };
    const off = pane.listen(h);
    return () => off();
  }, []);
  return (
    <div className="space-y-4">
      <CourseTabs value={tool} onChange={setTool} memory={`staff:${course.id}`} groups={[
        { id: "check", icon: "write", label: t("staffTools.group.check"), tabs: [{ id: "grading", label: t("grading.tab") }, { id: "snippets", label: t("snippets.tab") }] },
        { id: "marks", icon: "trend", label: t("staffTools.group.marks"), tabs: [{ id: "health", label: t("staffTools.health.title") }, { id: "factor", label: t("factor.tab") }] },
        { id: "live", icon: "pulse", label: t("staffTools.group.live"), tabs: [{ id: "queue", label: t("live.queueTab") }, { id: "pulse", label: t("live.pulseTab") }] },
        { id: "manage", icon: "sliders", label: t("staffTools.group.manage"), tabs: [{ id: "team", label: t("staffTeam.tab") }, { id: "edit", label: t("staffEdit.tab") }, { id: "preflight", label: t("preflight.tab") }, { id: "hours", label: t("staffTools.hours.title") }, { id: "faq", label: t("staffTools.faq.title") }] },
      ]} />

      <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
        {tool === "grading" && <StaffGrading course={course} account={account} />}
        {tool === "team" && <StaffTeam course={course} account={account} />}
        {tool === "edit" && <StaffEdit course={course} account={account} />}
        {tool === "factor" && <FactorLab course={course} account={account} />}
        {tool === "snippets" && <Snippets course={course} />}
        {/* Once opened they stay mounted: the session runs in them while other tools are used. */}
        {opened.queue && <div hidden={tool !== "queue"}><QueueHost course={course} shown={tool === "queue"} /></div>}
        {opened.pulse && <div hidden={tool !== "pulse"}><PulseHost course={course} /></div>}
        {tool === "preflight" && <Preflight course={course} account={account} />}
      </Suspense>
      {tool === "health" && <CourseHealth course={course} account={account} />}
      {tool === "faq" && <FaqTool course={course} account={account} />}
      {tool === "hours" && <OfficeHours course={course} />}
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("staffTools.intro")}</p>
    </div>
  );
}

// ---------- course health ----------

function CourseHealth({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  // Shared with the factor tool (same key), so the class is loaded once.
  const [cls, setCls] = useRam<ClassGrades | null>(`class:${course.id}`, null), items = cls?.items ?? [];
  const [sel, setSel] = useRam<number | "paste">(`class.item:${course.id}`, items[0]?.id ?? "paste");
  const [paste, setPaste] = useRam(`class.paste:${course.id}`, "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function load() {
    if (!account) return;
    setBusy(true); setErr("");
    try {
      const list = await loadClassItems(course, account, t("staffTools.health.courseTotal"));
      setCls({ items: list, at: Date.now() });
      if (list.length) setSel(list[0].id);
      else setErr(t("staffTools.health.none"));
    } catch (e) {
      setErr(String(e).includes("DEMO_MODE") ? t("staffTools.health.demo") : noPermission(e) ? t("staffTools.health.noPermission") : String(e instanceof Error ? e.message : e));
    } finally { setBusy(false); }
  }

  const values = sel === "paste" ? parseGradeColumn(paste) : items.find((i) => i.id === sel)?.values ?? [];
  const s = summarize(values);
  const bins = histogram(values.filter((v): v is number => v !== null).map((v) => Math.min(100, Math.max(0, v))));
  const peak = Math.max(1, ...bins.map((b) => b.count));
  const f = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "—");

  return (
    <Card className="space-y-3">
      <p className="text-xs text-slate-500">{t("staffTools.health.privacy")}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={load} disabled={busy || !account}>{busy ? t("common.loading") : cls ? <><AppIcon n="refresh" /> {t("staffTools.health.reload")}</> : <><AppIcon n="download" /> {t("staffTools.health.load")}</>}</Button>
        {cls && <LoadedAt at={cls.at} />}
        {items.length > 0 && (
          <select className="rounded-lg border border-slate-300 bg-white px-2 text-sm" value={sel} onChange={(e) => setSel(e.target.value === "paste" ? "paste" : Number(e.target.value))} aria-label={t("staffTools.health.item")}>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            <option value="paste">{t("staffTools.health.pasteOption")}</option>
          </select>
        )}
      </div>
      {err && <Alert tone="warn">{err}</Alert>}
      {sel === "paste" && (
        <label className="grid gap-1 text-sm">{t("staffTools.health.pasteLabel")}
          <Textarea rows={4} dir="ltr" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"95\n82\n\n70"} />
        </label>
      )}
      {s.n > 0 && (
        <>
          <dl className="grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
            {([["n", String(s.n)], ["missing", String(s.missing)], ["mean", f(s.mean)], ["median", f(s.median)], ["std", f(s.std)], ["q1", f(s.q1)], ["q3", f(s.q3)], ["iqr", f(s.iqr)], ["min", f(s.min)], ["max", f(s.max)]] as const).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 p-2">
                <dt className="text-xs text-slate-500">{t(`staffTools.health.stat.${k}`)}</dt>
                <dd className="text-lg font-bold tabular-nums" dir="ltr">{v}</dd>
              </div>
            ))}
          </dl>
          <figure>
            <svg viewBox="0 0 400 140" className="w-full" role="img" aria-label={t("staffTools.health.histogram")} direction="ltr">
              {bins.map((b, i) => {
                const h = (b.count / peak) * 110;
                return (
                  <g key={i}>
                    <rect x={i * 40 + 4} y={115 - h} width={32} height={h} rx={3} className="fill-brand-500" />
                    {b.count > 0 && <text x={i * 40 + 20} y={110 - h} textAnchor="middle" className="fill-slate-600 text-[11px]">{b.count}</text>}
                    <text x={i * 40 + 20} y={132} textAnchor="middle" className="fill-slate-500 text-[9px]">{b.from}</text>
                  </g>
                );
              })}
            </svg>
            <figcaption className="text-center text-xs text-slate-500">{t("staffTools.health.histogram")}</figcaption>
          </figure>
        </>
      )}
    </Card>
  );
}

// ---------- FAQ ----------

function FaqTool({ course, account }: { course: Course; account?: Account }) {
  const { t, i18n } = useTranslation();
  const [raw, setRaw] = useState("");
  const [extraNames, setExtraNames] = useState("");
  const [participants, setParticipants] = useState<string[] | null>(null);
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cost, setCost] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  async function loadNames() {
    setErr("");
    try {
      const names = new Set<string>();
      (await db.posts.where("courseHash").equals(course.courseHash).toArray()).forEach((p) => p.authorName && names.add(p.authorName));
      if (account) (await (await clientFor(account)).enrolledUsers(course.moodleId)).forEach((u) => names.add(u.fullname));
      setParticipants([...names]);
    } catch (e) { setParticipants([]); setErr(t("staffTools.faq.namesFailed", { msg: e instanceof Error ? e.message : String(e) })); }
  }

  const names = useMemo(() => [...(participants ?? []), ...extraNames.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)], [participants, extraNames]);
  const questions = useMemo(() => splitQuestions(raw), [raw]);
  const scrubbed = useMemo(() => questions.map((q) => scrubPII(q, names)), [questions, names]);
  const removed = scrubbed.reduce((n, r) => n + Object.values(r.counts).reduce((a, b) => a + b, 0), 0);
  const text = scrubbed.map((r, i) => `${i + 1}. ${r.text}`).join("\n");

  const system = `You help university teaching staff write an FAQ for the course "${course.fullname}". You receive anonymized student questions (personal details replaced with [name], [email], [id], [phone], [number], [link]). Group them into recurring topics, most frequent first. For each topic give: a short title, how many questions it covers, and a clear answer a lecturer could post on Moodle. Write every title and answer twice: Hebrew first, then English. Do not guess course-specific facts (dates, grading rules) you were not given: write [to fill in] instead. Output Markdown.`;

  async function run() {
    setBusy(true); setErr(""); setOut("");
    abort.current = new AbortController();
    try {
      await streamChat({ system, turns: [{ role: "user", text: `Questions:\n${text}` }], onText: (d) => setOut((o) => o + d), signal: abort.current.signal });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr(llmErrorText(e, t));
    } finally { setBusy(false); }
  }

  const html = () => `<!doctype html><html lang="${i18n.language}"><meta charset="utf-8"><body>${document.getElementById("faq-out")?.innerHTML ?? ""}</body></html>`;

  return (
    <Card className="space-y-3">
      <p className="text-xs text-slate-500">{t("staffTools.faq.intro")}</p>
      <Textarea rows={6} value={raw} onChange={(e) => { setRaw(e.target.value); setCost(null); }} placeholder={t("staffTools.faq.placeholder")} aria-label={t("staffTools.faq.questions")} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button variant="subtle" className="!py-1 text-xs" onClick={loadNames}><AppIcon n="users" /> {participants ? t("staffTools.faq.namesLoaded", { count: participants.length }) : t("staffTools.faq.loadNames")}</Button>
        <label className="flex flex-1 items-center gap-1">{t("staffTools.faq.extraNames")}
          <Input value={extraNames} onChange={(e) => setExtraNames(e.target.value)} placeholder={t("staffTools.faq.extraNamesPh")} />
        </label>
      </div>
      {questions.length > 0 && (
        <details className="rounded-xl bg-slate-50 p-2 text-sm" open>
          <summary className="cursor-pointer text-xs font-semibold"><AppIcon n="shield" /> {t("staffTools.faq.preview", { count: questions.length, removed })}</summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs" dir="auto">{text}</pre>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!questions.length || busy} onClick={async () => {
          if (cost === null) { setCost((await estimateChatCost({ system, turns: [{ role: "user", text }] }, 2500)).usd); return; }
          void run();
        }}>{busy ? t("common.loading") : cost === null ? <><AppIcon n="coin" /> {t("staffTools.faq.estimate")}</> : <><AppIcon n="sparkles" /> {t("staffTools.faq.run", { cost: cost.toFixed(3) })}</>}</Button>
        {busy && <Button variant="ghost" onClick={() => abort.current?.abort()}>{t("common.cancel")}</Button>}
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {out && (
        <>
          <div id="faq-out" className="rounded-xl border border-slate-200 p-3" aria-live="polite"><Markdown text={out} /></div>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={() => navigator.clipboard.writeText(out)}><AppIcon n="copy" /> {t("staffTools.faq.copyMd")}</Button>
            <Button variant="subtle" onClick={() => navigator.clipboard.writeText(html())}><AppIcon n="copy" /> {t("staffTools.faq.copyHtml")}</Button>
            <Button variant="subtle" onClick={() => downloadText("faq.md", out, "text/markdown;charset=utf-8")}><AppIcon n="download" /> {t("staffTools.faq.downloadMd")}</Button>
          </div>
        </>
      )}
    </Card>
  );
}

// ---------- office hours ----------

function OfficeHours({ course }: { course: Course }) {
  const { t, i18n } = useTranslation();
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const [p, setP] = useState<OfficeHoursPlan>({ days: [0], start: "14:00", end: "15:00", slotMin: 0, weeks: 13, from: today, place: "", course: course.shortname || course.fullname });
  const slots = useMemo(() => makeSlots(p), [p]);
  const [both, setBoth] = useState(false);
  useEffect(() => { loadAllLanguages().then(() => setBoth(true)).catch(() => {}); }, []);
  const dayNames = Array.from({ length: 6 }, (_, d) => new Date(2026, 0, 4 + d).toLocaleDateString(i18n.language, { weekday: "short" }));
  const dayName = (d: number, l: string) => new Date(2026, 0, 4 + d).toLocaleDateString(l, { weekday: "long" }).replace(/^יום\s+/, "");
  const when = (d: number) => dayName(d, i18n.language);
  const daysText = p.days.slice().sort().map(when).join(i18n.language === "he" ? " ו" : " & ");
  const lang = (l: "he" | "en") => t("staffTools.hours.announcement", { lng: l, course: course.fullname, days: p.days.slice().sort().map((d) => dayName(d, l)).join(l === "he" ? " ו" : " & "), start: p.start, end: p.end, place: p.place || "—", slot: p.slotMin ? t("staffTools.hours.slotNote", { lng: l, min: p.slotMin }) : "" });
  const announcement = both ? `${lang("he")}\n\n${lang("en")}` : lang(i18n.language === "en" ? "en" : "he");

  return (
    <Card className="space-y-3">
      <fieldset className="flex flex-wrap gap-1.5" aria-label={t("staffTools.hours.days")}>
        {dayNames.map((n, d) => (
          <label key={d} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${p.days.includes(d) ? "border-brand-600 bg-brand-50 font-semibold text-brand-800" : "border-slate-300"}`}>
            <input type="checkbox" className="sr-only" checked={p.days.includes(d)} onChange={(e) => setP({ ...p, days: e.target.checked ? [...p.days, d] : p.days.filter((x) => x !== d) })} />{n}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        <label className="grid gap-1">{t("staffTools.hours.from")}<Input type="time" value={p.start} onChange={(e) => setP({ ...p, start: e.target.value })} /></label>
        <label className="grid gap-1">{t("staffTools.hours.to")}<Input type="time" value={p.end} onChange={(e) => setP({ ...p, end: e.target.value })} /></label>
        <label className="grid gap-1">{t("staffTools.hours.slot")}
          <select className="rounded-lg border border-slate-300 bg-white px-2 py-2" value={p.slotMin} onChange={(e) => setP({ ...p, slotMin: Number(e.target.value) })}>
            <option value={0}>{t("staffTools.hours.oneBlock")}</option>
            {[10, 15, 20, 30].map((m) => <option key={m} value={m}>{t("staffTools.hours.minutes", { m })}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t("staffTools.hours.startDate")}<Input type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></label>
        <label className="grid gap-1">{t("staffTools.hours.weeks")}<Input type="number" min={1} max={20} value={p.weeks} onChange={(e) => setP({ ...p, weeks: Math.min(20, Math.max(1, Number(e.target.value) || 1)) })} /></label>
        <label className="grid gap-1">{t("staffTools.hours.place")}<Input value={p.place} maxLength={120} onChange={(e) => setP({ ...p, place: e.target.value })} placeholder={t("staffTools.hours.placePh")} /></label>
      </div>
      <p className="text-sm">{slots.length ? t("staffTools.hours.summary", { count: slots.length, days: daysText }) : t("staffTools.hours.noSlots")}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!slots.length} onClick={() => downloadIcs(officeHoursIcs(p, slots, t("staffTools.hours.eventTitle")), "office-hours.ics")}><AppIcon n="calendar" /> {t("staffTools.hours.ics")}</Button>
        <Button variant="subtle" disabled={!slots.length} onClick={() => navigator.clipboard.writeText(announcement)}><AppIcon n="copy" /> {t("staffTools.hours.copy")}</Button>
      </div>
      {slots.length > 0 && <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm" dir="auto">{announcement}</pre>}
    </Card>
  );
}
