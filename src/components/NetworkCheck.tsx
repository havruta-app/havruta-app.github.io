import { useState } from "react";
import { useTranslation } from "react-i18next";
import { netCheck, netReportText, type NetResult } from "../social/netcheck";
import { rememberCheck } from "../diag/debugReport";
import { Alert, Button, Card, errMsg } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Settings card: can this network reach the feed relays and make direct connections for study rooms? */
export function NetworkCheck() {
  const { t } = useTranslation();
  const [results, setResults] = useState<NetResult[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  async function run() {
    setBusy(true); setDone(false); setErr(""); setResults([]); setCopied(false);
    try { const r = await netCheck((x) => setResults((y) => [...y, x])); setResults(r); rememberCheck("network check", netReportText(r)); setDone(true); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  }

  const relaysOk = results.find((r) => r.id === "relays")?.ok;
  const rtcOk = results.find((r) => r.id === "rtc")?.ok && results.find((r) => r.id === "nat")?.ok !== false;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="wifi" /> {t("net.title")}</h2>
      <p className="text-sm text-slate-600">{t("net.intro")}</p>
      <Button onClick={run} disabled={busy}>{busy ? t("diag.running") : t("diag.run")}</Button>
      {err && <Alert tone="error">{err}</Alert>}
      {results.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          {results.map((r) => (
            <li key={r.id} className="flex items-start gap-2 p-2">
              <span aria-hidden>{r.ok ? (r.warn ? <AppIcon n="alert" /> : <AppIcon n="checkCircle" />) : <AppIcon n="xCircle" />}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium" dir={r.id.startsWith("relay:") ? "ltr" : undefined}>{r.id.startsWith("relay:") ? r.label : t(`net.items.${r.id}`)}</div>
                <div className="break-words text-xs text-slate-500" dir="ltr">{r.detail}{r.ms ? ` · ${r.ms} ms` : ""}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {done && (
        <>
          <Alert tone={relaysOk && rtcOk ? "success" : "warn"}>
            {[relaysOk ? t("net.feedOk") : t("net.feedBad"), rtcOk ? t("net.roomsOk") : t("net.roomsBad")].join(" ")}
          </Alert>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="subtle" onClick={async () => { await navigator.clipboard.writeText(netReportText(results)); setCopied(true); }}>{copied ? t("common.copied") : t("diag.copy")}</Button>
            <span className="text-xs text-slate-500">{t("net.privacy")}</span>
          </div>
        </>
      )}
    </Card>
  );
}
