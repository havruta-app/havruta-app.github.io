import { accountLabel } from "../moodle/institutions";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { diagnose, reportText, type CheckResult } from "../moodle/diagnose";
import { rememberCheck } from "../diag/debugReport";
import { Alert, Button, Card, Select, errMsg } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Settings card: run every Moodle call Havruta uses against the real site and share a report without personal data. */
export function MoodleCheck() {
  const { t, i18n } = useTranslation();
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const [accountId, setAccountId] = useState("");
  const [results, setResults] = useState<CheckResult[]>([]);
  const [report, setReport] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  if (!accounts?.length) return null;
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];

  async function run() {
    setBusy(true); setErr(""); setResults([]); setReport(""); setCopied(false);
    try {
      const acc: CheckResult[] = [];
      const { results: r, meta } = await diagnose(account, (x) => { acc.push(x); setResults([...acc]); });
      setReport(reportText(meta, r));
      rememberCheck("moodle check", reportText(meta, r));
    } catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  }

  const failed = results.filter((r) => !r.ok).length;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="pulse" /> {t("diag.title")}</h2>
      <p className="text-sm text-slate-600">{t("diag.intro")}</p>
      <div className="flex flex-wrap gap-2">
        {accounts.length > 1 && (
          <Select value={account.id} onChange={(e) => setAccountId(e.target.value)} className="w-auto">
            {accounts.map((a) => <option key={a.id} value={a.id}>{accountLabel(a, i18n.language)}</option>)}
          </Select>
        )}
        <Button onClick={run} disabled={busy}>{busy ? t("diag.running") : t("diag.run")}</Button>
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {results.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          {results.map((r) => (
            <li key={r.id} className="flex items-start gap-2 p-2">
              <span aria-hidden>{r.ok ? <AppIcon n="checkCircle" /> : r.listed === false ? <AppIcon n="ban" /> : <AppIcon n="xCircle" />}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t(`diag.items.${r.id}`, { defaultValue: r.fn })}</div>
                <div className="break-words text-xs text-slate-500" dir="ltr">{r.detail}{r.ms ? ` · ${r.ms} ms` : ""}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {report && (
        <>
          <Alert tone={failed ? "warn" : "success"}>{failed ? t("diag.someFailed", { count: failed }) : t("diag.allGood")}</Alert>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="subtle" onClick={async () => { await navigator.clipboard.writeText(report); setCopied(true); }}>{copied ? t("common.copied") : t("diag.copy")}</Button>
            <span className="text-xs text-slate-500">{t("diag.privacy")}</span>
          </div>
        </>
      )}
    </Card>
  );
}
