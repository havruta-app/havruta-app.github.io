/** After an exam: days since it was held, against the usual time for publishing grades, and a guided grade appeal. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { courseName } from "../courses/prefs";
import { DEFAULT_RULE, RULE_KEY, appealText, elapsed, type AppealPoint, type Reason, type Regulation } from "../grades/appeal";
import { staffOf } from "../courses/staff";
import { Modal } from "./Modal";
import { toast } from "./fx";
import { Button, Card, Input, Select, Textarea, formatDate } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const DAY = 86_400_000;
interface AfterState { sat?: number; hide?: string[] }

export function PostExam({ courseId }: { courseId: string }) {
  const { t, i18n } = useTranslation();
  const [now] = useState(() => Date.now());
  const key = `grades.after.${courseId}`;
  const past = useLiveQuery(() => db.plannerItems.filter((p) => !p.deleted && p.kind === "exam" && p.courseId === courseId && p.due * 1000 < now && p.due * 1000 > now - 60 * DAY).toArray(), [courseId, now]) ?? [];
  const st = useLiveQuery(() => getKV<AfterState>(key, {}), [key]);
  const rule = useLiveQuery(() => getKV<Regulation>(RULE_KEY, DEFAULT_RULE), []) ?? DEFAULT_RULE;
  const [appeal, setAppeal] = useState("");
  if (!st) return null;
  const list = [...past.map((p) => ({ id: p.id, title: p.title, at: p.due * 1000 })), ...(st.sat && !past.length ? [{ id: "sat", title: t("appeal.exam"), at: st.sat }] : [])]
    .filter((e) => !st.hide?.includes(e.id)).sort((a, b) => b.at - a.at).slice(0, 2);
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="calendar" /> {t("appeal.after")}</h2>
      {!list.length ? <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600"><span className="min-w-0 flex-1">{t("appeal.none")}</span>
        <Button variant="subtle" onClick={() => void setKV(key, { ...st, sat: Date.now(), hide: (st.hide ?? []).filter((x) => x !== "sat") })}><AppIcon n="hand" /> {t("appeal.sat")}</Button></div>
        : list.map((e) => { const x = elapsed(e.at, now, rule); return (
          <div key={e.id} className="space-y-1.5" data-testid="after-exam">
            <p className="text-sm"><b dir="auto">{e.title}</b>: {x.over ? t("appeal.over", { total: x.total }) : t("appeal.passed", { passed: x.passed, total: x.total, date: formatDate(e.at, i18n.language) })}</p>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, (x.passed / x.total) * 100)}%` }} /></div>
            <div className="flex flex-wrap gap-3 text-xs"><button type="button" className="min-h-8 text-brand-700 hover:underline" onClick={() => setAppeal(e.title)}><AppIcon n="write" /> {t("appeal.write")}</button>
              <button type="button" className="min-h-8 text-slate-600 hover:underline" onClick={() => void setKV(key, { ...st, hide: [...(st.hide ?? []), e.id], ...(e.id === "sat" ? { sat: undefined } : {}) })}><AppIcon n="check" /> {t("appeal.gotGrade")}</button></div>
          </div>); })}
      <details className="text-xs text-slate-600"><summary className="cursor-pointer">{t("appeal.rule")}</summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input type="number" min={1} max={120} key={rule.days} defaultValue={rule.days} aria-label={t("appeal.days")} className="!w-20 !py-1 text-center" onBlur={(e) => { const n = Math.min(120, Math.max(1, Math.round(Number(e.target.value)) || 14)); void setKV(RULE_KEY, { ...rule, days: n }); }} />
          <Select value={rule.mode} aria-label={t("appeal.mode")} className="!w-auto max-w-full !py-1" onChange={(e) => { const mode = e.target.value as Regulation["mode"]; void setKV(RULE_KEY, { mode, days: mode === "business" ? 10 : 14 }); }}>
            <option value="calendar">{t("appeal.calendar")}</option><option value="business">{t("appeal.business")}</option></Select></div>
        <p className="mt-1">{t("appeal.ruleHint")}</p></details>
      {appeal && <AppealDialog courseId={courseId} item={appeal} onClose={() => setAppeal("")} />}
    </Card>
  );
}

const blank = (): AppealPoint => ({ q: "", got: "", want: "", reason: "sum", why: "" });
export default function AppealDialog({ courseId, item, grade, onClose }: { courseId: string; item: string; grade?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const data = useLiveQuery(async () => ({ course: courseName(await db.courses.get(courseId)), staff: (await staffOf(courseId)).filter((s) => s.email) }), [courseId]);
  const [lang, setLang] = useState<"he" | "en">(i18n.language.startsWith("en") ? "en" : "he");
  const [name, setName] = useState("");
  const [what, setWhat] = useState(item);
  const [points, setPoints] = useState<AppealPoint[]>([blank()]);
  const [edited, setEdited] = useState<string | null>(null);
  const [to, setTo] = useState("");
  useEffect(() => { void getKV<string>("settings.displayName", "").then((n) => setName((x) => x || n)); }, []);
  const set = (i: number, p: Partial<AppealPoint>) => { setEdited(null); setPoints((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x))); };
  const made = appealText({ lang, course: data?.course ?? "", item: what, student: name, grade, points }), body = edited ?? made.body;
  const ready = points.some((p) => p.why.trim() || p.q.trim());
  const copy = async () => { try { await navigator.clipboard.writeText(body); toast(t("common.copied")); } catch { toast(t("appeal.copyManual"), 4000); } };
  return (
    <Modal wide title={<><AppIcon n="write" /> {t("appeal.title")}</>} onClose={onClose}>
      <p className="text-xs text-slate-600">{t("appeal.intro")}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-xs font-medium text-slate-600">{t("appeal.item")}<Input value={what} maxLength={120} dir="auto" onChange={(e) => { setEdited(null); setWhat(e.target.value); }} /></label>
        <label className="text-xs font-medium text-slate-600">{t("appeal.name")}<Input value={name} maxLength={80} dir="auto" onChange={(e) => { setEdited(null); setName(e.target.value); }} /></label>
      </div>
      {points.map((p, i) => (
        <fieldset key={i} className="space-y-2 rounded-xl border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold text-slate-600">{t("appeal.point", { n: i + 1 })}</legend>
          <div className="grid grid-cols-3 gap-2">
            {(["q", "got", "want"] as const).map((k) => <label key={k} className="text-xs text-slate-600">{t(`appeal.${k}`)}<Input value={p[k]} maxLength={40} inputMode={k === "q" ? "text" : "decimal"} onChange={(e) => set(i, { [k]: e.target.value })} className="!py-1" /></label>)}
          </div>
          <label className="block text-xs text-slate-600">{t("appeal.reason")}<Select value={p.reason} onChange={(e) => set(i, { reason: e.target.value as Reason })} className="!py-1">{(["sum", "solution", "rubric"] as const).map((r) => <option key={r} value={r}>{t(`appeal.reasons.${r}`)}</option>)}</Select></label>
          <label className="block text-xs text-slate-600">{t("appeal.why")}<Textarea rows={2} dir="auto" maxLength={1500} value={p.why} placeholder={t("appeal.whyPh")} onChange={(e) => set(i, { why: e.target.value })} /></label>
          {points.length > 1 && <button type="button" className="min-h-8 text-xs text-red-700 hover:underline" onClick={() => { setEdited(null); setPoints((l) => l.filter((_, k) => k !== i)); }}><AppIcon n="x" /> {t("appeal.removePoint")}</button>}
        </fieldset>
      ))}
      {points.length < 10 && <Button variant="subtle" onClick={() => { setEdited(null); setPoints((l) => [...l, blank()]); }}><AppIcon n="plus" /> {t("appeal.addPoint")}</Button>}
      <div className="flex items-center gap-2 text-xs"><span className="text-slate-600">{t("appeal.lang")}</span>
        <Select value={lang} aria-label={t("appeal.lang")} className="!w-auto !py-1" onChange={(e) => { setEdited(null); setLang(e.target.value as "he" | "en"); }}><option value="he">עברית</option><option value="en">English</option></Select></div>
      <label className="block text-xs font-medium text-slate-600">{t("appeal.draft")}<Textarea rows={9} dir={lang === "he" ? "rtl" : "ltr"} value={body} onChange={(e) => setEdited(e.target.value)} /></label>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void copy()} disabled={!ready}><AppIcon n="copy" /> {t("appeal.copy")}</Button>
        {!!data?.staff.length && <Select value={to} aria-label={t("appeal.to")} className="!w-auto max-w-full !py-1.5" onChange={(e) => setTo(e.target.value)}><option value="">{t("appeal.to")}</option>{data.staff.map((s) => <option key={s.email} value={s.email}>{s.name}</option>)}</Select>}
        {ready && <a className="rounded-lg px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50" href={`mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(made.subject)}&body=${encodeURIComponent(body)}`}><AppIcon n="mail" /> {t("appeal.mail")}</a>}
      </div>
    </Modal>
  );
}
