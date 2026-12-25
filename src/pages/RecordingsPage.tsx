/**
 * All recordings in one place: every visible course's lecture recordings (Panopto, Zoom, Kaltura…),
 * grouped by course, searchable, with a quick button to the university's video portal.
 * Links open in the browser, which signs in through the university (Moodle gives its token to its own app only).
 */
import { useSticky } from "../components/hooks";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Course } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { isLocalCourse } from "../courses/local";
import { courseRecordings, coursePageUrl, courseToolsUrl, panoptoPortals, type CourseRecordings } from "../moodle/recordings";
import { INSTITUTIONS } from "../moodle/institutions";
import { safeHref } from "../lib/safe";
import { RecordingRow } from "../components/RecordingRow";
import { useLearned } from "../moodle/recordingHosts";
import { getRecStates, watchProgress } from "../study/chapters";
import { courseLook } from "../components/look";
import { Card, PageTitle } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import { arrange } from "../courses/arrange";
import { semLabel } from "../util/semester";
import { DegreeSwitch } from "../components/Degrees";
import { useLens } from "../grades/degreeStore";

const MarkRecording = lazy(() => import("../components/MarkRecording"));
type BlockInfo = { hasBlock: boolean; links: { title: string; href: string }[] };
const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0591-\u05C7]/g, "").replace(/["'׳״]/g, "");

export function RecordingsPage() {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const [q, setQ] = useState("");
  const [only, setOnly] = useSticky("rec.course", "");
  const [sem, setSem] = useSticky("rec.sem", "");
  const lens = useLens(), { sees } = lens;
  const learned = useLearned();
  const data = useLiveQuery(async () => {
    const [courses, accounts, sections] = await Promise.all([db.courses.toArray(), db.accounts.toArray(), db.sections.toArray()]);
    const by = new Map<string, typeof sections>();
    for (const s of sections) by.set(s.courseId, [...(by.get(s.courseId) ?? []), s]);
    const moodle = courses.filter((c) => !isLocalCourse(c));
    const recs = await Promise.all(moodle.map(async (c) => courseRecordings(c.id, by.get(c.id) ?? [], await getKV<BlockInfo | null>(`recBlocks.${c.id}`, null))));
    const states = Object.fromEntries(await Promise.all(moodle.map(async (c) => [c.id, await getRecStates(c.id)] as const)));
    return { courses: moodle, accounts, recs, states, by };
  }, [learned]);
  const view = useMemo(() => {
    if (!data) return null;
    const courses = data.courses.filter((c) => !isHidden(c.id, prefs) && sees(c.id));
    const recOf = new Map(data.recs.map((r) => [r.courseId, r]));
    const portals = panoptoPortals(data.recs.flatMap((r) => [...r.items.map((i) => i.href), ...r.blockLinks.map((l) => l.href)]));
    for (const a of data.accounts) {
      const p = INSTITUTIONS.find((i) => i.id === a.institutionId)?.videoPortal;
      if (p && !portals.includes(p)) portals.push(p);
    }
    const needle = fold(q.trim());
    const sems = [...new Set(courses.map((c) => c.semester ?? ""))].sort().reverse();
    const inSem = sems.includes(sem) ? sem : ""; // a semester left from another degree counts as "all"
    const picks = courses.filter((c) => !inSem || c.semester === inSem);
    const groups = picks
      .filter((c) => !only || !picks.some((x) => x.id === only) || c.id === only)
      .map((c) => {
        const r = recOf.get(c.id)!;
        const items = needle ? r.items.filter((i) => fold(`${i.name} ${i.section}`).includes(needle) || fold(courseName(c, prefs)).includes(needle)) : r.items;
        return { c, r: { ...r, items } as CourseRecordings };
      })
      .filter(({ r }) => r.items.length || r.blockLinks.length || r.hasBlock || !needle)
      .sort((a, b) => Number(!(a.r.items.length + a.r.blockLinks.length)) - Number(!(b.r.items.length + b.r.blockLinks.length)));
    const picked = picks.some((c) => c.id === only) ? only : "";
    return { courses, picks, picked, sems, inSem, portals, groups, sections: arrange(groups, "semester", (g) => ({ semester: g.c.semester ?? "", institution: "", degree: "" })) };
  }, [data, prefs, q, only, sem, sees]);

  // Courses that were never opened on this device have no materials here yet: read them now, the shown semester first.
  const [left, setLeft] = useState(0);
  const ids = view && lens.ready ? [...view.picks, ...view.courses].map((c) => c.id) : [], key = [...new Set(ids)].sort().join();
  useEffect(() => {
    if (!key) return;
    void import("../moodle/sync").then((m) => m.readMissingContents([...new Set(ids)], setLeft));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view || !lens.ready) return null;
  const site = (c: Course) => data!.accounts.find((a) => a.id === c.accountId)?.siteUrl;
  const total = view.groups.reduce((n, g) => n + g.r.items.length + g.r.blockLinks.length, 0);

  const course = ({ c, r }: (typeof view.groups)[number]) => {
              const look = courseLook(c);
              const s = site(c);
              const count = r.items.length + r.blockLinks.length;
              // Nothing to open: one quiet line, with the places to look.
              if (!count) return (
                <div key={c.id} data-rec-none style={look.vars} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} aria-hidden />
                  <span className="min-w-0 break-words font-medium text-slate-700">{courseName(c, prefs)}</span>
                  <span className="text-xs text-slate-500">{r.hasBlock ? t("rec.inMoodle") : t("rec.none")}</span>
                  {s && <span className="flex gap-1 sm:ms-auto">
                    <a className="act" href={coursePageUrl(s, c.moodleId)} target="_blank" rel="noopener noreferrer">{t("rec.coursePage")}</a>
                    {!r.hasBlock && <a className="act" href={courseToolsUrl(s, c.moodleId)} target="_blank" rel="noopener noreferrer">{t("rec.tools")}</a>}
                  </span>}
                  <Suspense fallback={null}><MarkRecording sections={data!.by.get(c.id) ?? []} /></Suspense>
                </div>);
              return (
                <details key={`${c.id}:${!!q.trim() || !!view.picked}`} data-rec-course style={look.vars} open={!!q.trim() || !!view.picked} className="group">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 row [&::-webkit-details-marker]:hidden">
                    <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: "var(--course-accent)" }} aria-hidden />
                    <span className="min-w-0 flex-1 break-words font-semibold text-slate-800">{courseName(c, prefs)}</span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{count ? t("rec.progress", { done: watchProgress([...r.items.map((i) => i.id), ...r.blockLinks.map((l) => `b:${l.href}`)], data!.states[c.id] ?? {}).done, count }) : r.hasBlock ? <AppIcon n="play" /> : "0"}</span>
                    <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180"><AppIcon n="chevron" /></span>
                  </summary>
                  <div className="border-t border-slate-100 px-2 py-2">
                    <ul className="space-y-0.5">
                      {r.items.map((i) => <RecordingRow key={i.id} courseId={c.id} id={i.id} href={i.href} name={i.name} sub={i.section} host={i.host} st={data!.states[c.id]?.[i.id]} />)}
                      {r.blockLinks.map((l) => <RecordingRow key={l.href} courseId={c.id} id={`b:${l.href}`} href={l.href} name={l.title} sub={t("rec.fromBlock")} st={data!.states[c.id]?.[`b:${l.href}`]} />)}
                    </ul>
                    <div className="px-2"><Suspense fallback={null}><MarkRecording sections={data!.by.get(c.id) ?? []} /></Suspense></div>
                  </div>
                </details>
              );
  };

  return (
    <div data-tour="recordings" className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <PageTitle n="video" tone="rose">{t("rechub.title")}</PageTitle>
          <p className="mt-1 text-sm text-slate-600">{t("rechub.sub")}</p>
        </div>
        {view.portals.map((p) => (
          <a key={p} href={safeHref(p) ?? "#"} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-700 px-4 text-sm font-medium text-white shadow-sm transition hover:shadow-md">
            <AppIcon n="play" /> {t("rechub.portal")} <span className="text-xs opacity-80" dir="ltr">{new URL(p).hostname}</span>
          </a>
        ))}
      </header>
      <DegreeSwitch tracks={lens.tracks} view={lens.view} onView={(v) => void lens.setView(v)} />

      {view.courses.length === 0 ? (
        <Card className="py-10 text-center"><IconBadge n="video" tone="rose" size={56} /><p className="mt-2 text-sm text-slate-600">{t("rechub.noCourses")}</p></Card>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("rechub.search")} aria-label={t("rechub.search")}
              className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm" />
            {view.sems.length > 1 && <select value={view.inSem} onChange={(e) => setSem(e.target.value)} aria-label={t("tools.semester")} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm">
              <option value="">{t("tools.allSemesters")}</option>
              {view.sems.filter(Boolean).map((x) => <option key={x} value={x}>{semLabel(x, t)}</option>)}
            </select>}
            <select value={view.picked} onChange={(e) => setOnly(e.target.value)} aria-label={t("rechub.filter")} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm sm:w-64">
              <option value="">{t("rechub.all")}</option>
              {view.picks.map((c) => <option key={c.id} value={c.id}>{courseName(c, prefs)}</option>)}
            </select>
          </div>
          {left > 0 && <p role="status" data-rec-left className="flex items-center gap-2 text-sm text-slate-600"><span aria-hidden className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" /> {t("rechub.reading", { count: left })}</p>}
          {q && <p className="text-xs text-slate-500" aria-live="polite">{t("rechub.found", { count: total })}</p>}
          <div className="space-y-4">
            {view.sections.map((x, i) => {
              const n = x.items.reduce((sum, { r }) => sum + r.items.length + r.blockLinks.length, 0);
              const open = i === 0 || !!q.trim() || !!view.picked;
              if (view.sections.length === 1) return <div key="one" className="card rows overflow-hidden rounded-2xl bg-white shadow-sm">{x.items.map(course)}</div>;
              return (
                // Only the newest semester starts open.
                <details key={`${x.key}:${open}`} data-rec-semester={x.key} open={open} className="group/sem">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg [&::-webkit-details-marker]:hidden">
                    <span aria-hidden className="text-slate-400 transition group-open/sem:rotate-180"><AppIcon n="chevron" /></span>
                    <h2 className="min-w-0 break-words font-bold text-slate-900">{x.key ? semLabel(x.key, t) : t("degrees.noSemester")}</h2>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-600">{t("dash.courseCount", { count: x.items.length })}</span>
                    {n > 0 && <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-600">{t("rechub.count", { count: n })}</span>}
                  </summary>
                  <div className="mt-2 card rows overflow-hidden rounded-2xl bg-white shadow-sm">{x.items.map(course)}</div>
                </details>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">{t("rec.hint")}</p>
        </>
      )}
    </div>
  );
}
