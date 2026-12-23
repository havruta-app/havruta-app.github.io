/**
 * Everything students know about a course, in one place: grades of past semesters, how it went with each lecturer,
 * reviews from open sources, and Havruta's own ratings. Used in the timetable, on the campus screen and in the course.
 */
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { courseKey } from "../crypto/hash";
import { db, type Course } from "../db/db";
import { codeForms, courseCodeOf } from "../mail/match";
import { semLabel } from "../util/semester";
import { AppIcon } from "../components/ui/AppIcons";
import CourseHistogramCard from "./CourseHistogramCard";
import { CF_URL, loadReviews, mentions, rating, type CfReview } from "./cfReviews";
import { loadHistograms } from "./data";
import { isCampus } from "./registry";
import { lecturerStats, loadStaff, type LecturerStats } from "./staff";
import type { CampusId } from "./types";

const OwnReviews = lazy(() => import("../components/Reviews"));
const HAS_STATS: CampusId[] = ["technion", "tau"];
/** As many equal columns as fit where this is shown. */
const columns = (rem: number) => ({ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${rem}rem), 1fr))` });
const box = "rounded-2xl border border-slate-200 p-4";
const h3 = "text-sm font-semibold text-slate-800";

export default function CourseInsights({ institutionId, code, lecturers = [], own = true, grades = true, children }: { children?: ReactNode; institutionId: string; code: string; lecturers?: string[]; own?: boolean; grades?: boolean }) {
  const id = institutionId.replace(/^il-/, ""), campus = isCampus(id) ? id : null;
  return (
    <div className="space-y-4" data-insights={code}>
      {campus && HAS_STATS.includes(campus) && <div className="grid items-start gap-4" style={columns(22)}>
      {campus && grades && <CourseHistogramCard campus={campus} code={code} bare />}
      {campus && HAS_STATS.includes(campus) && lecturers.length > 0 && <Lecturers campus={campus} code={code} names={lecturers} />}
      </div>}
      {campus === "technion" && <CheeseForkReviews code={code} lecturers={lecturers} />}
      {(own || children) && <div className="grid items-start gap-4" style={columns(24)}>{own && <Own institutionId={institutionId} code={code} />}{children}</div>}
    </div>
  );
}

function Own({ institutionId, code }: { institutionId: string; code: string }) {
  const [key, setKey] = useState(""), [alt, setAlt] = useState<string>();
  useEffect(() => { let live = true; setKey(""); void (async () => {
    // A student of this course gets the same page of ratings as in the course itself.
    const forms = codeForms(code), accounts = new Set((await db.accounts.where("institutionId").equals(institutionId).toArray().catch(() => [])).map((a) => a.id));
    const mine = await db.courses.filter((c) => !!c.courseKey && accounts.has(c.accountId) && codeForms(courseCodeOf(c)).some((f) => forms.includes(f))).first();
    const k = mine?.courseKey ?? await courseKey(institutionId, code);
    if (live) { setAlt(mine?.altKey); setKey(k); }
  })(); return () => { live = false; }; }, [institutionId, code]);
  if (!key) return null;
  return <Suspense fallback={null}><OwnReviews key={key} embedded course={{ courseKey: key, altKey: alt, courseHash: key } as Course} /></Suspense>;
}

function Lecturers({ campus, code, names }: { campus: CampusId; code: string; names: string[] }) {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState<{ name: string; s: LecturerStats | null }[]>([]);
  const all = names.join("|");
  useEffect(() => {
    let live = true;
    void Promise.all([loadHistograms(campus), loadStaff(campus)]).then(([h, s]) => { if (live && h && s) setRows(all.split("|").map((name) => ({ name, s: lecturerStats(h, s, code, name) }))); }).catch(() => { /* offline: nothing to show */ });
    return () => { live = false; };
  }, [campus, code, all]);
  const f = (n: number) => n.toLocaleString(i18n.language, { maximumFractionDigits: 1 });
  const known = rows.filter((r) => r.s);
  if (!known.length) return null;
  return (
    <section className={`space-y-3 ${box}`} data-lecturers>
      <h3 className={h3}><AppIcon n="user" /> {t("campus.lecturers")}</h3>
      <ul className="space-y-1.5">
        {known.map(({ name, s }) => (
          <li key={name} className="flex items-start gap-2 text-sm">
            <span className="min-w-0 flex-1"><bdi className="font-medium text-slate-800">{name}</bdi>
              <span className="block text-xs leading-relaxed text-slate-500">{t(s!.kind === "own" ? "campus.lecturerOwn" : "campus.lecturerCourse", { count: s!.semesters.length, last: semLabel([...s!.semesters].sort().at(-1)!, t) })}</span></span>
            <span className="shrink-0 rounded-lg bg-slate-50 px-2 py-0.5 text-center"><b className="tabular-nums text-slate-900">{f(s!.mean)}</b><span className="block text-xs text-slate-500">{t("campus.mean")}</span></span>
          </li>
        ))}
      </ul>
      <p className="text-xs leading-relaxed text-slate-500">{t("campus.lecturerAll", { mean: f(known[0].s!.course) })}</p>
    </section>
  );
}

function Rank({ icon, label, value }: { icon: string; label: string; value: number }) {
  const { i18n } = useTranslation();
  return <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-0.5 text-xs text-slate-600"><AppIcon n={icon} /> {label} <b className="tabular-nums text-slate-900">{value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })}</b><span dir="ltr">/ 5</span></span>;
}

const STEP = 4;
function CheeseForkReviews({ code, lecturers }: { code: string; lecturers: string[] }) {
  const { t } = useTranslation();
  const [list, setList] = useState<CfReview[] | null>(null), [failed, setFailed] = useState(false);
  const [n, setN] = useState(STEP), [who, setWho] = useState("");
  const load = () => { setFailed(false); return loadReviews(code).then(setList, () => setFailed(true)); };
  useEffect(() => { let live = true; setList(null); setFailed(false); setN(STEP); setWho(""); void loadReviews(code).then((r) => live && setList(r), () => live && setFailed(true)); return () => { live = false; }; }, [code]);
  const named = useMemo(() => lecturers.map((name) => ({ name, count: (list ?? []).filter((r) => mentions(r.text, name)).length })).filter((x) => x.count), [list, lecturers.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (list ?? []).filter((r) => !who || mentions(r.text, who)), r = list && rating(list);
  const chip = (on: boolean) => `min-h-8 rounded-full px-2.5 text-xs font-medium ring-1 ${on ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-slate-600 ring-slate-200"}`;
  return (
    <section className={`space-y-3 ${box}`} data-cf-reviews>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`${h3} me-auto`}><AppIcon n="chat" /> {t("campus.reviews")}{!!list?.length && <span className="font-normal text-slate-500"> ({list.length})</span>}</h3>
        {r && <><Rank icon="star" label={t("campus.general")} value={r.general} /><Rank icon="hourglass" label={t("campus.load")} value={r.load} /></>}
      </div>
      {failed ? <p className="text-sm text-slate-600">{t("campus.reviewsFailed")} <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => void load()}>{t("campus.retry")}</button></p>
        : !list ? <div className="h-12 animate-pulse rounded-xl bg-slate-100" role="status" aria-label={t("campus.reading")} />
        : !list.length ? <p className="text-sm text-slate-600">{t("campus.noReviews")}</p> : <>
          {named.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("campus.reviewsBy")}>
              <button type="button" aria-pressed={!who} className={chip(!who)} onClick={() => { setWho(""); setN(STEP); }}>{t("campus.allReviews")}</button>
              {named.map((x) => <button key={x.name} type="button" aria-pressed={who === x.name} className={chip(who === x.name)} onClick={() => { setWho(x.name); setN(STEP); }}>{t("campus.mentions", { name: x.name, n: x.count })}</button>)}
            </div>
          )}
          <ul className="grid items-start gap-3" style={columns(24)}>{shown.slice(0, n).map((x, i) => <Post key={`${x.at}:${i}`} r={x} />)}</ul>
          {shown.length > n && <button type="button" className="min-h-9 text-sm font-medium text-brand-700 hover:underline" onClick={() => setN(n + 8)}>{t("campus.moreReviews", { count: shown.length - n })}</button>}
        </>}
      <p className="text-xs text-slate-500">{t("campus.reviewsSource")} <a href={CF_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">CheeseFork</a></p>
    </section>
  );
}

const LONG = 320;
function Post({ r }: { r: CfReview }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false), long = r.text.length > LONG;
  return (
    <li className="rounded-xl bg-slate-50 p-3 text-sm">
      <p className="mb-1 flex flex-wrap gap-x-2 text-xs text-slate-500">{r.semester && <span>{semLabel(r.semester, t)}</span>}{!!r.general && <span>{t("campus.general")} {r.general}/5</span>}{!!r.load && <span>{t("campus.load")} {r.load}/5</span>}</p>
      <p dir="auto" className="whitespace-pre-line break-words leading-relaxed text-slate-700">{long && !open ? `${r.text.slice(0, LONG).trimEnd()}…` : r.text}</p>
      {long && <button type="button" aria-expanded={open} className="mt-1 text-xs font-medium text-brand-700 hover:underline" onClick={() => setOpen(!open)}>{t(open ? "campus.less" : "campus.more")}</button>}
    </li>
  );
}
