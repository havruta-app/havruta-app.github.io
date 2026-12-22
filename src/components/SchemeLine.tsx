import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { getKV } from "../db/db";
import { schemeKey, type Scheme } from "../study/syllabusApply";
import { AppIcon } from "./ui/AppIcons";

/** The grade breakdown read from the syllabus, in one line. */
export function SchemeLine({ courseId }: { courseId: string }) {
  const { t } = useTranslation();
  const s = useLiveQuery(() => getKV<Scheme | null>(schemeKey(courseId), null), [courseId]);
  if (!s || (!s.weights.length && !s.magen)) return null;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700" data-testid="scheme"><span className="font-semibold"><AppIcon n="scale" /> {t("scan.weights")}:</span>
      {s.weights.map((w, i) => <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5"><bdi>{w.name}</bdi> {w.pct}%</span>)}
      {s.magen && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">{t("scan.magenShort")}</span>}
      {s.minExam !== undefined && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{t("scan.minShort", { min: s.minExam })}</span>}</p>
  );
}
