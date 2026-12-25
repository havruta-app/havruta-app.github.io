import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SITTINGS, type FinalExam } from "../grades/scheme";

/** A small number field that shows what Moodle has until something is typed; clearing it goes back to Moodle. */
export function Num({ value, hint, onChange, label, max = 100, className = "" }: { value?: number; hint?: number | null; onChange: (n: number | undefined) => void; label: string; max?: number; className?: string }) {
  const show = (n?: number) => (n === undefined ? "" : String(Math.round(n * 10) / 10));
  const [s, setS] = useState(show(value)), typing = useRef(false);
  useEffect(() => { if (!typing.current) setS(show(value)); }, [value]);
  return <input type="number" inputMode="decimal" min={0} max={max} step="any" aria-label={label} value={s} placeholder={hint == null ? "–" : show(hint)}
    onFocus={() => { typing.current = true; }} onBlur={() => { typing.current = false; setS(show(value)); }}
    onChange={(e) => { setS(e.target.value); const n = Number(e.target.value); onChange(e.target.value === "" || !Number.isFinite(n) ? undefined : Math.max(0, Math.min(max, n))); }}
    className={`h-11 min-w-0 rounded-xl border border-slate-300 bg-white px-1 text-center text-base font-semibold tabular-nums text-slate-900 md:h-10 ${className}`} />;
}
export function Pair<T extends string>({ value, items, onChange, label }: { value: T; items: { id: T; label: string; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="inline-flex shrink-0 rounded-xl bg-slate-100 p-0.5 text-sm">
      {items.map((i) => <button key={i.id} type="button" title={i.title} aria-pressed={value === i.id} onClick={() => onChange(i.id)} className={`min-h-10 rounded-lg px-3 font-medium transition md:min-h-9 ${value === i.id ? "bg-white text-brand-800 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900"}`}>{i.label}</button>)}
    </span>
  );
}

/** The three sittings of the final exam and which one counts. `moodle`: the grades found there. */
export function SittingInputs({ exam, moodle, blur, onChange }: { exam: FinalExam; moodle?: FinalExam["sittings"]; blur: string; onChange: (p: Partial<FinalExam>) => void }) {
  const { t } = useTranslation();
  const list = SITTINGS.filter((k) => k !== "special" || exam.sittings.special !== undefined || moodle?.special !== undefined);
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2" data-sittings>
      <span className="flex gap-2">{list.map((k) => (
        <label key={k} className="flex w-16 flex-col gap-1 text-xs text-slate-600">{t(`scheme.sitting.${k}`)}
          <Num className={`w-full ${blur}`} label={t(`scheme.sitting.${k}`)} value={exam.sittings[k]} hint={moodle?.[k]} onChange={(n) => onChange({ sittings: { ...exam.sittings, [k]: n } })} /></label>))}</span>
      <Pair label={t("scheme.policy")} value={exam.sittingPolicy} onChange={(sittingPolicy) => onChange({ sittingPolicy })} items={[{ id: "last", label: t("scheme.last") }, { id: "best", label: t("scheme.best") }]} />
    </div>
  );
}
