import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SaveAs } from "./secret";
import { downloadJSON, makeBackupFile, restoreBackupFile } from "../backup/localFile";
import { useLiveQuery } from "dexie-react-hooks";
import { bringBack, copyDays } from "../backup/copies";
import { Alert, Button, Card, Field, Input, errMsg } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Download an encrypted backup file, or restore one, with no cloud involved. */
export function LocalBackupCard() {
  const { t, i18n } = useTranslation();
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

  const days = useLiveQuery(copyDays, []) ?? [];
  const dayText = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(i18n.language === "he" ? "he-IL" : "en-GB", { weekday: "long", day: "numeric", month: "long" });
  async function back(day: string) {
    if (!confirm(t("localBackup.backConfirm", { day: dayText(day) }))) return;
    setBusy(true); setMsg(null);
    try { setMsg({ tone: "success", text: t("localBackup.backDone", { count: await bringBack(day) }) }); }
    catch (e) { setMsg({ tone: "error", text: t(`localBackup.err.${errMsg(e)}`, { defaultValue: t("localBackup.err.BACKUP_CORRUPT") }) }); } finally { setBusy(false); }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold"><AppIcon n="save" /> {t("localBackup.title")}</h2>
        <p className="text-sm text-slate-600">{t("localBackup.sub")}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <SaveAs name="Havruta backup" />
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
      </div>
      {days.length > 0 && (
        <div className="border-t border-slate-200 pt-3" data-day-copies>
          <p className="text-sm font-medium">{t("localBackup.copies")}</p>
          <p className="text-xs text-slate-600">{t("localBackup.copiesSub")}</p>
          <div className="mt-2 flex flex-wrap gap-2">{days.map((d) => <Button key={d} type="button" variant="subtle" disabled={busy} onClick={() => void back(d)}><AppIcon n="undo" /> {dayText(d)}</Button>)}</div>
        </div>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("localBackup.privacy")}</p>
    </Card>
  );
}
