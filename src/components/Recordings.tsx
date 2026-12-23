import { Suspense, lazy, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV, type Account } from "../db/db";
import { isDemo } from "../demo/mode";
import { coursePageUrl, courseToolsUrl, findRecordings, type SectionLike } from "../moodle/recordings";
import { courseName } from "../courses/prefs";
import { ShareButton } from "../share/ShareButton";
import { getRecStates, publicUrl, watchProgress } from "../study/chapters";
import { RecordingRow } from "./RecordingRow";
import { useLearned } from "../moodle/recordingHosts";
import { AppIcon } from "./ui/AppIcons";

interface BlockInfo { hasBlock: boolean; links: { title: string; href: string }[] }

/** "Recordings and videos" at the top of a course's materials: Panopto, Zoom, Kaltura, YouTube and other video links, video files and the Panopto block. */
const MarkRecording = lazy(() => import("./MarkRecording"));
const OPEN_KEY = "havruta.recOpen";
/** Whether the card starts open: the user's last choice for this course, else open only for a short list. */
function readOpen(courseId: string, count: number): boolean {
  try {
    const v = (JSON.parse(localStorage.getItem(OPEN_KEY) || "{}") as Record<string, boolean>)[courseId];
    if (typeof v === "boolean") return v;
  } catch { /* no saved choice */ }
  return count <= 3;
}
function saveOpen(courseId: string, open: boolean) {
  try {
    const all = JSON.parse(localStorage.getItem(OPEN_KEY) || "{}") as Record<string, boolean>;
    all[courseId] = open;
    localStorage.setItem(OPEN_KEY, JSON.stringify(all));
  } catch { /* storage full or blocked: the choice is just not remembered */ }
}

/** How many recording links a course has (for the tab badge). */
export function useRecordingCount(courseId: string, sections: SectionLike[] | undefined): number {
  useLearned();
  const block = useLiveQuery(() => getKV<BlockInfo | null>(`recBlocks.${courseId}`, null), [courseId]);
  return (sections ? findRecordings(sections).length : 0) + (block?.links.length ?? 0) + (block?.hasBlock && !block.links.length ? 1 : 0);
}

export function Recordings({ courseId, moodleId, sections, account, full, onOpenTab }: { courseId: string; moodleId: number; sections: SectionLike[]; account?: Account; full?: boolean; onOpenTab?: () => void }) {
  const { t } = useTranslation();
  const block = useLiveQuery(() => getKV<BlockInfo | null>(`recBlocks.${courseId}`, null), [courseId]);
  useLearned();
  const found = findRecordings(sections);
  const teach = <Suspense fallback={null}><MarkRecording sections={sections} /></Suspense>;
  const count = found.length + (block?.links.length ?? 0) + (block?.hasBlock && !block.links.length ? 1 : 0);
  const [open, setOpen] = useState(() => readOpen(courseId, count));
  const [withNotes, setWithNotes] = useState(false);
  const site = account?.siteUrl;
  const states = useLiveQuery(() => getRecStates(courseId), [courseId]) ?? {};
  const rows = [...found.map((r) => ({ id: r.id, href: r.href, name: r.name, sub: r.section, host: r.host })), ...(block?.links ?? []).map((l) => ({ id: `b:${l.href}`, href: l.href, name: l.title, sub: t("rec.fromBlock"), host: undefined }))];
  const prog = watchProgress(rows.map((r) => r.id), states);
  const chapters = rows.filter((r) => states[r.id]?.marks.length);

  if (!found.length && !block?.hasBlock) {
    if (!site) return null;
    return (
      <div className="text-xs text-slate-500">
        <AppIcon n="video" /> {t("rec.lookingFor")}{" "}
        <a className="text-brand-700 hover:underline" href={coursePageUrl(site, moodleId)} target="_blank" rel="noopener noreferrer">{t("rec.coursePage")}</a>
        {" · "}
        <a className="text-brand-700 hover:underline" href={courseToolsUrl(site, moodleId)} target="_blank" rel="noopener noreferrer">{t("rec.tools")}</a>
        {teach}
      </div>
    );
  }

  const list = (
    <>
      {rows.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-violet-900">
          <span>{t("rec.progress", { done: prog.done, count: prog.total })}</span>
          <span className="h-1.5 min-w-20 flex-1 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuenow={prog.pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("rec.progressLabel")}>
            <span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${prog.pct}%` }} /></span>
          {chapters.length > 0 && <>
            <label className="flex items-center gap-1"><input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />{t("rec.withNotes")}</label>
            <ShareButton label={t("rec.shareChapters")} build={async () => {
              const name = courseName((await db.courses.get(courseId)) ?? undefined);
              return { v: 1, t: "chapters", title: t("rec.shareTitle", { course: name }), course: name || undefined, recs: chapters.map((r) => ({ name: r.name, url: isDemo() ? undefined : publicUrl(states[r.id].url ?? r.href),
                marks: states[r.id].marks.map((m) => ({ t: m.t, title: m.title, ...(withNotes && m.note ? { note: m.note } : {}) })) })) };
            }} />
          </>}
        </div>
      )}
      <ul className="mt-2 space-y-0.5">
        {rows.map((r) => <RecordingRow key={r.id} courseId={courseId} {...r} st={states[r.id]} />)}
        {block?.hasBlock && !block.links.length && site && (
          <li><a href={coursePageUrl(site, moodleId)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-medium text-slate-800 hover:bg-white"><span aria-hidden><AppIcon n="play" /></span>{t("rec.blockOpen")}</a></li>
        )}
      </ul>
    </>
  );
  const hint = <><p className="mt-2 text-xs text-violet-900">{t("rec.hint")}</p>{teach}</>;

  if (full) return (
    <section className="rounded-2xl bg-violet-50 p-4 ring-1 ring-violet-200" aria-labelledby={`rec-${courseId}`}>
      <h2 id={`rec-${courseId}`} className="flex items-center gap-2 font-semibold text-violet-900"><AppIcon n="video" /> {t("rec.title")} <span className="text-sm font-normal text-violet-800">({count})</span></h2>
      {list}
      {hint}
    </section>
  );

  return (
    <details open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) { setOpen(o); saveOpen(courseId, o); } }}
      className="group rounded-2xl bg-violet-50 px-4 py-3 ring-1 ring-violet-200">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold text-violet-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden><AppIcon n="video" /></span>
        <span className="flex-1">{t("rec.title")} <span className="text-sm font-normal text-violet-800">({count})</span></span>
        {onOpenTab && <button type="button" onClick={(e) => { e.preventDefault(); onOpenTab(); }} className="rounded-lg px-2 py-1 text-xs font-normal text-violet-800 hover:bg-violet-100">{t("rec.openTab")}</button>}
        <span aria-hidden className="text-violet-700 transition-transform group-open:rotate-180"><AppIcon n="chevron" /></span>
      </summary>
      {list}
      {hint}
    </details>
  );
}
