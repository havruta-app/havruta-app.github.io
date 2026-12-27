import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { getKV } from "../db/db";
import { cleanScheme, examWeight, modelKey } from "../grades/scheme";
import { schemeKey, type Scheme } from "../study/syllabusApply";
import { AppIcon } from "./ui/AppIcons";

/** How the grade is made, in one line: what the student set, else what the syllabus said. */
export function SchemeLine({ courseId }: { courseId: string }) {
  const { t } = useTranslation();
  const got = useLiveQuery(async () => ({ s: await getKV<Scheme | null>(schemeKey(courseId), null), m: cleanScheme(await getKV<unknown>(modelKey(courseId), null)) }), [courseId]);
  if (!got) return null;
  const { s, m } = got, min = m ? m.finalExam.minExamGrade : s?.minExam;
  const parts = m ? [...m.components.map((c) => ({ name: c.label || t(`scheme.kind.${c.kind}`), pct: c.weight, magen: c.rule === "protective" })), { name: t("scheme.final"), pct: examWeight(m), magen: false }] : s?.weights ?? [];
  if (m ? !m.components.length : !parts.length && !s?.magen) return null;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700" data-testid="scheme"><span className="font-semibold"><AppIcon n="scale" /> {t("scan.weights")}:</span>
      {parts.map((w, i) => <span key={i} className={`rounded-full px-2 py-0.5 ${w.magen ? "bg-emerald-50 text-emerald-800" : "bg-slate-100"}`}><bdi>{w.name}</bdi> {w.pct}%{w.magen && ` ${t("scan.magenShort")}`}</span>)}
      {!m && s?.magen && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">{t("scan.magenShort")}</span>}
      {min !== undefined && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{t("scan.minShort", { min })}</span>}
      {s?.minHomework !== undefined && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{t("scan.minHwShort", { min: s.minHomework })}</span>}</p>
  );
}
