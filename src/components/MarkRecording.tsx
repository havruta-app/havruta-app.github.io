/** "A recording is missing?": pick a link from the course; links to the same site are recordings from then on. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { findRecordings, linkOf, type ModuleLike, type SectionLike } from "../moodle/recordings";
import { lessonOf, markNotRecording, markRecording, useLearned } from "../moodle/recordingHosts";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export default function MarkRecording({ sections }: { sections: SectionLike[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const learned = useLearned();
  const recs = findRecordings(sections), known = new Set(recs.map((r) => r.id));
  const links = sections.flatMap((s) => s.modules).filter((m) => linkOf(m));
  const hostOf = (m: ModuleLike) => new URL(linkOf(m)!).hostname;
  const byMe = (m: ModuleLike) => !!learned && (learned.links.includes(linkOf(m)!) || learned.hosts.includes(hostOf(m).toLowerCase()));
  const shown = links.filter((m) => !known.has(`m${m.id}`) || byMe(m));
  if (!shown.length && !recs.length) return null;
  /** How many links of this course marking this one brings along. */
  const others = (m: ModuleLike) => (lessonOf(m, [])?.host ? shown.filter((x) => x !== m && hostOf(x) === hostOf(m)).length : 0);
  const pick = async (m: ModuleLike, on: boolean) => {
    const more = others(m), r = await markRecording(m, on);
    if (r && on) toast(r.host ? t("rec.mark.learnedSite", { host: r.host, count: more + 1 }) : t("rec.mark.learnedLink"), 6000);
  };
  return (
    <div className="mt-1" data-mark-recording>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="act">{t("rec.mark.open")}</button>
      {open && (
        <div className="space-y-1 rounded-xl bg-white p-3 text-start ring-1 ring-slate-200">
          {shown.length > 0 && <p className="text-xs text-slate-600">{t("rec.mark.how")}</p>}
          <ul className="max-h-64 overflow-y-auto">
            {shown.map((m) => (
              <li key={m.id} className="flex min-h-11 items-center gap-2 text-sm text-slate-800">
                <span className="min-w-0 flex-1"><span className="block truncate" dir="auto">{m.name}</span><span className="block truncate text-xs text-slate-500" dir="ltr">{hostOf(m)}</span></span>
                <button type="button" onClick={() => void pick(m, !byMe(m))} className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-slate-100">
                  {byMe(m) ? <><AppIcon n="undo" /> {t("rec.mark.undo")}</> : <><AppIcon n="video" /> {t("rec.mark.do")}{others(m) > 0 && ` ${t("rec.mark.more", { count: others(m) })}`}</>}</button>
              </li>
            ))}
          </ul>
          {recs.length > 0 && <details className="border-t border-slate-100 pt-1"><summary className="min-h-9 cursor-pointer py-2 text-xs font-medium text-slate-600">{t("rec.mark.wrong")}</summary>
            <ul className="max-h-64 overflow-y-auto">{recs.map((r) => (
              <li key={r.id} className="flex min-h-11 items-center gap-2 text-sm text-slate-800"><span className="min-w-0 flex-1 truncate" dir="auto">{r.name}</span>
                <button type="button" className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-slate-100" onClick={() => void markNotRecording(r).then(() => toast(t("rec.mark.removed"), 6000, { label: t("dnd.undo"), run: () => void markNotRecording(r, false) }))}>{t("rec.mark.not")}</button></li>))}</ul></details>}
        </div>
      )}
    </div>
  );
}
