import { useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadJSON, makeBackupFile, restoreBackupFile } from "../backup/localFile";
import { getKV } from "../db/db";
import { Alert, Button, Card, Field, Input, errMsg } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Download an encrypted backup file, or restore one, with no cloud involved. */
export function LocalBackupCard() {
  const { t } = useTranslation();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [withSecrets, setWithSecrets] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function download() {
    if (pw.length < 8) return setMsg({ tone: "error", text: t("localBackup.weak") });
    if (pw !== pw2) return setMsg({ tone: "error", text: t("localBackup.mismatch") });
    setBusy(true); setMsg(null);
    try {
      downloadJSON(`havruta-backup-${new Date().toISOString().slice(0, 10)}.havruta.json`, await makeBackupFile(pw, withSecrets));
      setMsg({ tone: "success", text: t("localBackup.saved") }); setPw(""); setPw2("");
    } catch (e) { setMsg({ tone: "error", text: errMsg(e) }); } finally { setBusy(false); }
  }

  async function restore(file: File) {
    const password = prompt(t("localBackup.askPassword"));
    if (!password) return;
    setBusy(true); setMsg(null);
    try {
      const r = await restoreBackupFile(JSON.parse(await file.text()), password);
      setMsg({ tone: "success", text: t("localBackup.restored", { count: r.secrets }) });
    } catch (e) {
      const c = errMsg(e);
      setMsg({ tone: "error", text: t(`localBackup.err.${c}`, { defaultValue: t("localBackup.err.NOT_A_BACKUP") }) });
    } finally { setBusy(false); }
  }

  async function downloadPreMerge() {
    const snap = await getKV<unknown>("backup.preMerge", null);
    if (!snap) return setMsg({ tone: "error", text: t("localBackup.noPreMerge") });
    downloadJSON("havruta-before-last-cloud-merge.json", snap);
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold"><AppIcon n="save" /> {t("localBackup.title")}</h2>
        <p className="text-sm text-slate-600">{t("localBackup.sub")}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label={t("localBackup.password")}><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label={t("localBackup.password2")}><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={withSecrets} onChange={(e) => setWithSecrets(e.target.checked)} />{t("localBackup.withSecrets")}</label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={download} disabled={busy}><AppIcon n="download" /> {t("localBackup.download")}</Button>
        <label className="inline-flex cursor-pointer items-center rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium hover:bg-slate-200">
          <AppIcon n="upload" /> {t("localBackup.restore")}
          <input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void restore(f); }} />
        </label>
        <button type="button" className="text-xs text-slate-500 underline" onClick={downloadPreMerge}>{t("localBackup.preMerge")}</button>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("localBackup.privacy")}</p>
    </Card>
  );
}
