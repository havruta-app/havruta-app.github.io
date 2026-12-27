/** "Course rating and tips": anonymous answers from students of every semester of this course. */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../db/db";
import { listReviews, myReviewKey, sendReview, subscribeReviews, summary, type Review } from "../social/reviews";
import { gradeCounts } from "../social/reviewBody";
import { hasOfficialGrades } from "../campus/official";
import { BUCKETS } from "../campus/types";
import { Bars } from "../campus/Bars";
import { courseCodeOf } from "../mail/codes";
import { filterModerated } from "../social/moderationStore";
import { privacyLint } from "../social/moderation";
import { ReportButton, useModeration } from "./ModerationUI";
import { toast } from "./fx";
import { Alert, Button, Card, Select, Textarea } from "./ui";
import { AppIcon } from "./ui/AppIcons";

function Scale({ label, value, onChange, ends }: { label: string; value: number; onChange: (n: number) => void; ends: [string, string] }) {
  return (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">{label}</legend>
      <div className="flex gap-1.5">{[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-pressed={value === n} aria-label={`${label}: ${n}`} onClick={() => onChange(n)}
          className={`min-h-11 min-w-0 flex-1 rounded-lg font-semibold ${value === n ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{n}</button>))}</div>
      <div className="mt-0.5 flex justify-between text-xs text-slate-500"><span>{ends[0]}</span><span>{ends[1]}</span></div>
    </fieldset>
  );
}

const Plain = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div>;

function Form({ course, mine, old, grades, onDone }: { course: Course; grades: boolean; mine?: Review; old?: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const [hours, setHours] = useState(mine?.hours ?? 6);
  const [fair, setFair] = useState(mine?.fair ?? 0), [material, setMaterial] = useState(mine?.material ?? 0);
  const [rec, setRec] = useState<boolean | null>(mine?.rec ?? null);
  const [tip, setTip] = useState(mine?.tip ?? "");
  const [grade, setGrade] = useState(mine?.grade);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const lint = privacyLint(tip);
  const send = async (gone = false) => {
    setBusy(true); setErr("");
    try {
      await sendReview(course.courseKey!, gone ? null : { hours, fair, material, rec: rec!, tip, grade, sem: mine?.sem ?? course.semester });
      if (old) await sendReview(course.altKey!, null); // it was under the course's older id
      toast(t(gone ? "reviews.withdrawn" : "reviews.sent")); onDone();
    } catch (e) { setErr(t((e as Error).message === "RATE" ? "reviews.rate" : "reviews.failed")); } finally { setBusy(false); }
  };
  return (
    <div data-testid="review-form"><Card className="space-y-4">
      <label className="block text-sm"><span className="font-medium">{t("reviews.hoursQ")}</span> <b className="tabular-nums">{hours}</b>
        <input type="range" min={0} max={40} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="mt-1 block w-full accent-brand-600" /></label>
      <Scale label={t("reviews.fair")} value={fair} onChange={setFair} ends={[t("reviews.low"), t("reviews.high")]} />
      <Scale label={t("reviews.material")} value={material} onChange={setMaterial} ends={[t("reviews.low"), t("reviews.high")]} />
      <fieldset className="text-sm"><legend className="mb-1 font-medium">{t("reviews.recQ")}</legend>
        <div className="flex gap-2">{([true, false] as const).map((v) => <button key={String(v)} type="button" aria-pressed={rec === v} onClick={() => setRec(v)} className={`min-h-11 flex-1 rounded-lg font-medium ${rec === v ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}><AppIcon n="thumb" className={v ? "" : "rotate-180"} /> {t(v ? "reviews.yes" : "reviews.no")}</button>)}</div></fieldset>
      <label className="block text-sm"><span className="font-medium">{t("reviews.tipQ")}</span>
        <Textarea rows={3} maxLength={280} dir="auto" value={tip} onChange={(e) => setTip(e.target.value)} placeholder={t("reviews.tipPh")} className="mt-1" /></label>
      {(grades || grade !== undefined) && <label className="block text-sm"><span className="font-medium">{t("reviews.gradeQ")}</span>
        <Select value={grade ?? ""} onChange={(e) => setGrade(e.target.value === "" ? undefined : Number(e.target.value))} className="mt-1" data-testid="review-grade">
          <option value="">{t("reviews.gradeNo")}</option>
          {BUCKETS.map((b, i) => <option key={b} value={i}>{b}</option>)}
        </Select>
        <span className="mt-1 block text-xs text-slate-500">{t("reviews.gradeHint")}</span></label>}
      <p className="text-xs text-slate-500">{t("reviews.rules")}</p>
      {lint.length > 0 && <Alert tone="warn">{t("reviews.lint")}</Alert>}
      {err && <Alert tone="error">{err}</Alert>}
      <p className="text-xs text-slate-500"><AppIcon n="globe" /> {t("reviews.public")}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !fair || !material || rec === null || lint.length > 0} onClick={() => void send()}>{t(mine ? "reviews.update" : "reviews.send")}</Button>
        <Button variant="ghost" onClick={onDone}>{t("common.cancel")}</Button>
        {mine && <Button variant="ghost" disabled={busy} onClick={() => { if (confirm(t("reviews.withdrawQ"))) void send(true); }}><AppIcon n="trash" /> {t("reviews.withdraw")}</Button>}
      </div>
    </Card></div>
  );
}

/** `embedded`: inside another card, in a narrow column (timetable, campus screen). */
export default function Reviews({ course, embedded, institutionId }: { course: Course; embedded?: boolean; institutionId?: string }) {
  const Box = embedded ? Plain : Card;
  const { t } = useTranslation();
  const key = course.courseKey!, alt = course.altKey;
  const all = useLiveQuery(async () => [...(await listReviews(key)), ...(alt ? await listReviews(alt) : [])], [key, alt]);
  const { enf, myLock } = useModeration();
  const [me, setMe] = useState(""), [meAlt, setMeAlt] = useState(""), [open, setOpen] = useState(false), [allTips, setAllTips] = useState(false);
  useEffect(() => { let live = true; void myReviewKey(key).then((k) => { if (live) setMe(k.pk); }).catch(() => {}); if (alt) void myReviewKey(alt).then((k) => { if (live) setMeAlt(k.pk); }).catch(() => {}); return () => { live = false; }; }, [key, alt]);
  useEffect(() => {
    const close: (() => void)[] = []; let dead = false;
    for (const k of alt ? [key, alt] : [key]) void subscribeReviews(k).then((c) => { if (dead) c(); else close.push(c); }).catch(() => {});
    return () => { dead = true; close.forEach((c) => c()); };
  }, [key, alt]);
  // Grades from students only where nothing official is published.
  const [grades, setGrades] = useState(false), code = courseCodeOf(course);
  useEffect(() => { let live = true; void (async () => {
    const inst = institutionId ?? (course.accountId ? (await db.accounts.get(course.accountId))?.institutionId : undefined);
    const no = !!inst && !(await hasOfficialGrades(inst, code));
    if (live) setGrades(no);
  })().catch(() => {}); return () => { live = false; }; }, [institutionId, course.accountId, code]);
  const list = useMemo(() => filterModerated(all ?? [], enf), [all, enf]);
  if (!all) return null;
  const s = summary(list), now = all.find((r) => r.author === me), before = meAlt ? all.find((r) => r.author === meAlt) : undefined, mine = now ?? before, tips = list.filter((r) => r.tip);
  const counts = grades ? gradeCounts(list) : null;
  const one = (n: number) => n.toFixed(1).replace(/\.0$/, "");
  const stat = (icon: string, label: string, value: string, sub: string, frac: number) => (
    <div className="rounded-2xl bg-slate-50 p-3 text-center"><div className="text-xs text-slate-600"><AppIcon n={icon} /> {label}</div>
      <div className="mt-1"><b className="text-2xl tabular-nums">{value}</b> <span className="text-xs text-slate-500">{sub}</span></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, frac * 100)}%` }} /></div></div>
  );
  return (
    <div className={embedded ? "space-y-4 rounded-2xl border border-slate-200 p-4" : "space-y-4"} data-own-reviews={embedded || undefined}>
      <Box className="space-y-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className={`flex-1 font-semibold ${embedded ? "text-sm" : ""}`}><AppIcon n="star" /> {t(embedded ? "campus.ownReviews" : "reviews.title")}</h2>
          {s.n > 0 && <span className="text-xs text-slate-500">{t("reviews.count", { count: s.n })}</span>}</div>
        {s.n ? <>
          <div className={embedded ? "grid gap-2" : "grid grid-cols-2 gap-2 sm:grid-cols-4"} style={embedded ? { gridTemplateColumns: "repeat(auto-fit, minmax(8.5rem, 1fr))" } : undefined} data-testid="review-stats">
            {stat("hourglass", t("reviews.hours"), one(s.hours), t("reviews.perWeek"), s.hours / 20)}
            {stat("scale", t("reviews.fair"), one(s.fair), "/ 5", s.fair / 5)}
            {stat("video", t("reviews.material"), one(s.material), "/ 5", s.material / 5)}
            {stat("thumb", t("reviews.rec"), `${s.rec}%`, "", s.rec / 100)}
          </div>
          {s.n < 5 && <p className="text-xs text-slate-500">{t("reviews.few")}</p>}
        </> : <p className="text-sm text-slate-600">{t("reviews.none")}</p>}
        {myLock || enf.hiddenAuthors.has(me) ? <><Alert tone="error"><AppIcon n="ban" /> {t("mod.composerLocked")}</Alert>{mine && <Button variant="ghost" onClick={() => { if (confirm(t("reviews.withdrawQ"))) void sendReview(now ? key : alt ?? key, null).then(() => toast(t("reviews.withdrawn")), () => toast(t("reviews.failed"))); }}><AppIcon n="trash" /> {t("reviews.withdraw")}</Button>}</> : course.role === "staff" ? <p className="text-xs text-slate-500">{t("reviews.staff")}</p>
          : !open && me && <Button variant={s.n ? "subtle" : "primary"} onClick={() => setOpen(true)}><AppIcon n="write" /> {t(mine ? "reviews.edit" : "reviews.write")}</Button>}
      </Box>
      {open && me && <Form course={course} mine={mine} old={!!before} grades={grades} onDone={() => setOpen(false)} />}
      {counts && <Box className="space-y-2"><div data-testid="community-grades"><h2 className={`font-semibold ${embedded ? "text-sm" : ""}`}><AppIcon n="chart" /> {t("reviews.grades")}</h2>
        <div dir="ltr" className="mx-auto w-full max-w-md"><Bars buckets={counts} label={`${t("reviews.grades")}. ${counts.map((n, i) => `${BUCKETS[i]}: ${n}`).join(", ")}`} /></div>
        <p className="text-xs text-slate-500">{t("reviews.gradesFrom", { count: counts.reduce((a, b) => a + b, 0) })}</p></div></Box>}
      {tips.length > 0 && <Box><h2 className={`mb-2 font-semibold ${embedded ? "text-sm" : ""}`}><AppIcon n="bulb" /> {t("reviews.tips")}</h2>
        <ul className={embedded ? "grid gap-x-6" : "divide-y divide-slate-100"} style={embedded ? { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 20rem), 1fr))" } : undefined}>{tips.slice(0, embedded && !allTips ? 4 : undefined).map((r) => (
          <li key={r.author} className="flex items-start gap-2 py-3 text-sm"><div className="min-w-0 flex-1"><p className="break-words" dir="auto">{r.tip}</p>
            <p className="mt-1 text-xs text-slate-500">{r.sem ? `${t("reviews.sem")} ` : ""}{r.sem && <bdi dir="ltr">{r.sem}</bdi>}{[me, meAlt].includes(r.author) && ` · ${t("reviews.mine")}`}</p></div>
            {![me, meAlt].includes(r.author) && <ReportButton targetType="post" targetPubkey={r.author} eventId={r.id} courseHash={course.courseHash} excerpt={r.tip} />}</li>))}</ul>
        {embedded && !allTips && tips.length > 4 && <button type="button" className="act" onClick={() => setAllTips(true)}>{t("reviews.allTips", { n: tips.length })}</button>}</Box>}
      <p className="text-xs text-slate-500">{t("reviews.note")}</p>
    </div>
  );
}
