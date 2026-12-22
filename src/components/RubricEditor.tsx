import { useTranslation } from "react-i18next";
import { rubricMax, type Rubric } from "../staff/grading";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const rid = () => Math.random().toString(36).slice(2, 8);

/** Questions with points, and reusable deduction chips. Shared by every TA through the team pack. */
export function RubricEditor({ rubric, onChange }: { rubric: Rubric; onChange: (r: Rubric) => void }) {
  const { t } = useTranslation();
  const setQ = (i: number, p: Partial<Rubric["questions"][number]>) => onChange({ ...rubric, questions: rubric.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  const setD = (i: number, p: Partial<Rubric["deductions"][number]>) => onChange({ ...rubric, deductions: rubric.deductions.map((d, j) => (j === i ? { ...d, ...p } : d)) });
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <h4 className="text-xs font-semibold text-slate-600">{t("grading.questions")} · {t("grading.maxTotal", { n: rubricMax(rubric) })}</h4>
        {rubric.questions.map((q, i) => (
          <div key={q.id} className="flex items-center gap-1.5">
            <Input value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} aria-label={t("grading.qLabel")} className="!py-1 min-w-0 flex-1" />
            <Input type="number" min={0} value={q.max} onChange={(e) => setQ(i, { max: Math.max(0, Number(e.target.value) || 0) })} aria-label={t("grading.qMax")} className="!w-20 !py-1" />
            <button type="button" onClick={() => onChange({ ...rubric, questions: rubric.questions.filter((_, j) => j !== i) })} disabled={rubric.questions.length < 2} aria-label={t("grading.remove")} className="rounded px-1.5 text-slate-500 hover:text-red-700 disabled:opacity-30"><AppIcon n="x" /></button>
          </div>
        ))}
        <Button variant="subtle" className="!py-1 text-xs" onClick={() => onChange({ ...rubric, questions: [...rubric.questions, { id: rid(), label: String(rubric.questions.length + 1), max: 10 }] })}><AppIcon n="plus" /> {t("grading.addQuestion")}</Button>
      </div>
      <div className="min-w-0 space-y-1.5">
        <h4 className="text-xs font-semibold text-slate-600">{t("grading.deductions")}</h4>
        {rubric.deductions.map((d, i) => (
          <div key={d.id} className="flex items-center gap-1.5">
            <Input type="number" value={-Math.abs(d.points)} onChange={(e) => setD(i, { points: -Math.abs(Number(e.target.value) || 0) })} aria-label={t("grading.points")} className="!w-20 !py-1" />
            <Input value={d.label} onChange={(e) => setD(i, { label: e.target.value })} placeholder={t("grading.dedPlaceholder")} aria-label={t("grading.dedLabel")} className="!py-1 min-w-0 flex-1" />
            <button type="button" onClick={() => onChange({ ...rubric, deductions: rubric.deductions.filter((_, j) => j !== i) })} aria-label={t("grading.remove")} className="rounded px-1.5 text-slate-500 hover:text-red-700"><AppIcon n="x" /></button>
          </div>
        ))}
        <Button variant="subtle" className="!py-1 text-xs" onClick={() => onChange({ ...rubric, deductions: [...rubric.deductions, { id: rid(), label: "", points: -5 }] })}><AppIcon n="plus" /> {t("grading.addDeduction")}</Button>
      </div>
    </div>
  );
}
