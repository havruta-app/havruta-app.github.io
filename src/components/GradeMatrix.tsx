import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Cell } from "../grades/calc";
import { sensitivity, type Scored } from "../grades/scheme";
import { AppIcon } from "./ui/AppIcons";

const TONE: Record<Cell["state"], string> = {
  "fail-min": "bg-red-100 text-red-900",
  fail: "bg-red-50 text-red-800",
  magen: "bg-violet-100 text-violet-900",
  pass: "bg-white text-slate-800",
  excellent: "bg-emerald-100 text-emerald-900",
};
const MARK: Record<Cell["state"], string> = { "fail-min": "x", fail: "", magen: "shield", pass: "", excellent: "star" };

/** Final grade for each exam grade × what the other items get. Scrolls inside itself on phones. */
export function GradeMatrix({ parts, minExam }: { parts: Scored[]; minExam?: number }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(5);
  const m = sensitivity(parts, { minExamGrade: minExam, step, from: step >= 10 ? 40 : 50 });
  if (!m) return null;
  return (
    <details className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
      <summary className="cursor-pointer text-sm font-semibold"><AppIcon n="copy" /> {t("analytics.matrixTitle")}</summary>
      <p className="mt-1 text-xs text-slate-500">{t(m.assumptions.length ? "analytics.matrixHint" : "scheme.matrixOne")}</p>
      <div className="mt-2 flex items-center gap-2 text-xs">
        {t("analytics.step")}
        {[5, 10].map((s) => <button key={s} type="button" onClick={() => setStep(s)} className={`rounded-lg px-2 py-0.5 ${step === s ? "bg-brand-700 text-white" : "ring-1 ring-slate-200"}`}>{s}</button>)}
      </div>
      <div className="relative mt-2 max-w-full overflow-x-auto">
        <table className={`w-full ${m.assumptions.length ? "min-w-[22rem]" : ""} border-separate text-center text-xs tabular-nums`} style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th scope="col" className="px-1 text-start font-medium text-slate-500">{t("analytics.examCol")}</th>
              {m.assumptions.map((a) => <th scope="col" key={a} className="px-1 font-medium text-slate-500">{t("analytics.othersAt", { v: a })}</th>)}
              {!m.assumptions.length && <th scope="col" className="px-1 font-medium text-slate-500">{t("grades.finalWouldBe")}</th>}
            </tr>
          </thead>
          <tbody>
            {m.exams.map((e, i) => (
              <tr key={e}>
                <th scope="row" className="px-1 text-start font-semibold">{e}</th>
                {m.cells[i].map((c, j) => (
                  <td key={j} className={`rounded px-1 py-1 ${TONE[c.state]}`} title={t(`analytics.state.${c.state}`)}>
                    {c.final}{MARK[c.state] && <span aria-hidden className="ms-0.5 text-[11px]"><AppIcon n={MARK[c.state]} /></span>}
                    <span className="sr-only"> {t(`analytics.state.${c.state}`)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
        {(Object.keys(TONE) as Cell["state"][]).filter((s) => s !== "magen" || parts.some((p) => p.rule === "protective")).filter((s) => s !== "fail-min" || minExam).map((s) => (
          <span key={s} className={`rounded px-1.5 ${TONE[s]} ring-1 ring-slate-200`}>{MARK[s] && <AppIcon n={MARK[s]} />} {t(`analytics.state.${s}`)}</span>
        ))}
      </div>
    </details>
  );
}
