/** What is inside a course starter pack: the guest page, and the preview before sharing. */
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import type { SharedStarter } from "./payload";
import { AppIcon } from "../components/ui/AppIcons";

export default function StarterCard({ item }: { item: SharedStarter }) {
  const { t, i18n } = useTranslation();
  const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const h = "mb-2 text-sm font-semibold";
  const quota = (q: SharedStarter["quotas"][number]) => [q.required && (q.total ? t("starter.of", { n: q.required, total: q.total }) : t("starter.need", { n: q.required })), q.dropLowest && t("starter.drop", { count: q.dropLowest })].filter(Boolean).join(" · ");
  return (
    <div className="space-y-3" data-testid="starter">
      {(item.inst || item.code || item.credits) && <p className="flex flex-wrap gap-2 text-xs text-slate-600">
        {item.inst && <span className="rounded-full bg-slate-100 px-2 py-0.5"><bdi>{item.inst}</bdi></span>}
        {item.code && <span className="rounded-full bg-slate-100 px-2 py-0.5"><bdi>{item.code}</bdi></span>}
        {item.credits && <span className="rounded-full bg-slate-100 px-2 py-0.5">{t("starter.credits", { n: item.credits })}</span>}
      </p>}
      {(item.weights.length > 0 || item.magen || item.minExam !== undefined || item.quotas.length > 0) && <Card>
        <h2 className={h}><AppIcon n="scale" /> {t("scan.weights")}</h2>
        <ul className="space-y-2 text-sm">
          {item.weights.map((w, i) => <li key={i} className="flex items-center gap-2"><span className="w-28 shrink-0 break-words" dir="auto">{w.name}{w.magen && <span className="block text-xs text-emerald-800">{t("scan.magenShort")}</span>}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-600" style={{ width: `${w.pct}%` }} /></span><b className="w-12 text-end tabular-nums">{w.pct}%</b></li>)}
          {item.quotas.map((q, i) => <li key={`q${i}`} className="text-slate-600">{t(`scan.kinds.${q.kind}`)}: {quota(q)}</li>)}
          {item.magen && !item.weights.some((w) => w.magen !== undefined) && <li className="text-emerald-800"><AppIcon n="check" /> {t("scan.magenShort")}</li>}
          {item.minExam !== undefined && <li className="text-amber-800">{t("scan.minShort", { min: item.minExam })}</li>}
        </ul>
      </Card>}
      {item.exams.length > 0 && <Card><h2 className={h}><AppIcon n="pencil" /> {t("starter.exams")}</h2>
        <ul className="space-y-1 text-sm">{item.exams.map((e) => <li key={e.term}><b>{t(`scan.moed.${e.term}`)}</b> · {day(e.date)}{e.time && <> · <bdi dir="ltr">{e.time}</bdi></>}</li>)}</ul></Card>}
      {item.topics.length > 0 && <Card><h2 className={h}><AppIcon n="copy" /> {t("starter.topics", { count: item.topics.length })}</h2>
        <ul className="flex flex-wrap gap-1.5 text-xs">{item.topics.map((x) => <li key={x} className="max-w-full break-words rounded-full bg-slate-100 px-2.5 py-1" dir="auto">{x}</li>)}</ul></Card>}
      {item.links.length > 0 && <Card><h2 className={h}><AppIcon n="link" /> {t("starter.links")}</h2><LinkList links={item.links} /></Card>}
    </div>
  );
}
export function LinkList({ links, onRemove }: { links: SharedStarter["links"]; onRemove?: (url: string) => void }) {
  const { t } = useTranslation();
  return (
    <ul className="space-y-1 text-sm">{links.map((l) => (
      <li key={l.url} className="flex items-center gap-2">
        <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 flex-1 break-words text-brand-700 hover:underline"><span dir="auto">{l.title}</span> <bdi dir="ltr" className="text-xs text-slate-500">{new URL(l.url).hostname}</bdi></a>
        {onRemove && <button type="button" onClick={() => onRemove(l.url)} aria-label={t("starter.removeLink", { title: l.title })} className="min-h-8 min-w-8 rounded-lg text-red-700 hover:bg-red-50"><AppIcon n="x" /></button>}
      </li>))}</ul>
  );
}
