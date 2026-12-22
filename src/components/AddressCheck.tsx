import { useState } from "react";
import { useTranslation } from "react-i18next";
import { precheck, precheckAdvice, type PrecheckReport } from "../moodle/precheck";
import { proxyUrl } from "../moodle/sync";
import { AppIcon } from "./ui/AppIcons";

const ICON = { ok: "checkCircle", warn: "alert", fail: "xCircle" } as const;

/** "Check this address" on the connect screen: runs before any login and sends no personal data. */
export function AddressCheck({ siteUrl, onCanonical }: { siteUrl: string; onCanonical?: (url: string) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<PrecheckReport | null>(null);

  async function run() {
    setBusy(true); setReport(null);
    try {
      const r = await precheck(siteUrl, { proxyUrl: await proxyUrl() });
      setReport(r);
      const root = r.config?.wwwroot;
      if (root && onCanonical && root.replace(/\/+$/, "") !== siteUrl.trim().replace(/\/+$/, "")) onCanonical(root.replace(/\/+$/, ""));
    } finally { setBusy(false); }
  }

  const advice = report && precheckAdvice(report);
  return (
    <div className="space-y-2">
      <button type="button" onClick={run} disabled={busy || siteUrl.length < 10}
        className="text-xs font-medium text-brand-700 underline-offset-2 hover:underline disabled:opacity-50">
        <AppIcon n="pulse" /> {busy ? t("precheck.running") : t("precheck.run")}
      </button>
      {report && (
        <div className="space-y-2 rounded-lg bg-white p-3 text-xs ring-1 ring-slate-200" aria-live="polite">
          <ul className="space-y-1">
            {report.results.map((r) => (
              <li key={r.step} className="flex gap-2">
                <span aria-hidden><AppIcon n={ICON[r.status]} /></span>
                <span className="flex-1">{t(`precheck.step.${r.step}`)}{r.step === "login" && r.detail ? `: ${t(`precheck.login.${r.detail}`, { defaultValue: r.detail })}` : ""}</span>
                <span className="sr-only">{t(`precheck.status.${r.status}`)}</span>
              </li>
            ))}
          </ul>
          {advice && <p className="rounded-md bg-slate-50 px-2 py-1.5 text-slate-700"><AppIcon n="bulb" /> {t(`precheck.advice.${advice}`)}</p>}
          <p className="text-[11px] text-slate-400">{t("precheck.privacy")}</p>
        </div>
      )}
    </div>
  );
}
