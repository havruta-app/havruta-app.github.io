/** "Hand in 9 of 11" and "the 2 lowest don't count": the pills and the per-course settings. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Assignment, Grade } from "../db/db";
import { groupsOf, type QuotaRule, type QuotaStatus } from "../grades/quota";
import { saveQuotaRules, useQuotaRules, useQuotaStatus } from "./useQuota";
import { Card, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const TONE: Record<QuotaStatus["state"], string> = { met: "pill-ok", ok: "pill-info", tight: "pill-warn", missed: "pill-urgent" };

export function QuotaPills({ courseId, compact = false }: { courseId: string; compact?: boolean }) {
  const { t } = useTranslation();
  const list = useQuotaStatus(courseId);
  if (!list.length) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {list.map((q) => {
        const name = q.name || t(`quota.group.${q.mod === "quiz" ? "quiz" : "assign"}`);
        const count = t("quota.count", { done: Math.min(q.submitted, q.required), required: q.required });
        const more = q.state === "met" ? t("quota.met") : q.state === "missed" ? t("quota.missed") : q.state === "tight" ? t("quota.tight") : q.canSkip > 0 ? t("quota.canSkip", { count: q.canSkip }) : "";
        return (
          <span key={q.key} data-quota={q.state} title={name} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[q.state]}`}>
            {compact ? (q.state === "met" ? <><AppIcon n="check" /> {count}</> : count) : <>{name}: {count}{more && ` · ${more}`}</>}
          </span>
        );
      })}
    </span>
  );
}

export function QuotaEditor({ courseId, items, assignments }: { courseId: string; items: Grade[]; assignments: Assignment[] }) {
  const { t } = useTranslation();
  const rules = useQuotaRules(courseId);
  const [open, setOpen] = useState(false);
  const groups: { key: string; name: string; n: number }[] = groupsOf(items).map((g) => ({ key: g.key, name: g.name || t(`quota.group.${g.mod}`), n: g.items.length }));
  // Assignments that aren't in the gradebook yet can still have a submission requirement.
  if (!groups.length && assignments.length > 1) groups.push({ key: "mod:assign", name: t("quota.group.assign"), n: assignments.length });
  if (!groups.length) return null;
  const set = (key: string, patch: QuotaRule) => {
    const next = { ...rules, [key]: { ...rules[key], ...patch } };
    if (!next[key].required && !next[key].dropLowest && !next[key].total) delete next[key];
    void saveQuotaRules(courseId, next);
  };
  const num = (v: string, max: number) => { const n = Math.floor(Number(v)); return v === "" || !(n > 0) ? undefined : Math.min(max, n); };
  return (
    <Card className="space-y-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 text-start">
        <span className="min-w-0 flex-1"><span className="font-semibold"><AppIcon n="copy" /> {t("quota.title")}</span><span className="block text-xs text-slate-500">{t("quota.sub")}</span></span>
        <span aria-hidden className={`text-slate-400 transition ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
      </button>
      <QuotaPills courseId={courseId} />
      {open && (
        <ul className="space-y-3">
          {groups.map((g) => (
            <li key={g.key} className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
              <p className="font-medium">{g.name} <span className="text-xs font-normal text-slate-500">({t("quota.items", { count: g.n })})</span></p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                <label className="flex items-center gap-2">{t("quota.required")}
                  <Input type="number" min={0} max={60} placeholder="–" key={`r${rules[g.key]?.required}`} defaultValue={rules[g.key]?.required ?? ""} className="!w-20 !py-1 text-center" onBlur={(e) => set(g.key, { required: num(e.target.value, 60) })} />
                </label>
                <label className="flex items-center gap-2">{t("quota.total")}
                  <Input type="number" min={0} max={60} placeholder={String(g.n)} key={`t${rules[g.key]?.total}`} defaultValue={rules[g.key]?.total ?? ""} className="!w-20 !py-1 text-center" onBlur={(e) => set(g.key, { total: num(e.target.value, 60) })} />
                </label>
                <label className="flex items-center gap-2">{t("quota.drop")}
                  <Input type="number" min={0} max={20} placeholder="–" key={`d${rules[g.key]?.dropLowest}`} defaultValue={rules[g.key]?.dropLowest ?? ""} className="!w-20 !py-1 text-center" onBlur={(e) => set(g.key, { dropLowest: num(e.target.value, 20) })} />
                </label>
              </div>
            </li>
          ))}
          <li className="text-xs text-slate-500">{t("quota.hint")}</li>
        </ul>
      )}
    </Card>
  );
}
