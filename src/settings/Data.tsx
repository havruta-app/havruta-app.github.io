/** What the app learned, the plain file of the data, and deleting it all. */
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "../components/fx";
import { Alert, Button, Card, errMsg } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { vault } from "../crypto/vault";
import { db, getKV } from "../db/db";
import { exportSnapshot, importSnapshot } from "../db/snapshot";
import { isDemo } from "../demo/mode";

const LeaveDialog = lazy(() => import("../sync/LeaveDialog"));

/** What the student's own corrections taught, and one button to forget it. */
export function LearnedCard() {
  const { t } = useTranslation(), n = useLiveQuery(() => db.algoFeedback.count(), []) ?? 0;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="bulb" /> {t("learned.title")}</h2>
      <p className="text-xs text-slate-500">{t("learned.hint")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">{n ? t("learned.count", { count: n }) : t("learned.none")}</span>
        <Button variant="subtle" disabled={!n} onClick={async () => { await (await import("../algorithms/feedback")).forget(); toast(t("learned.done")); }}>{t("learned.reset")}</Button>
      </div>
    </Card>
  );
}

/** The plain file, for this browser. Under the encrypted one (LocalBackup.tsx), which is the one to move with. */
export function PlainFile() {
  const { t } = useTranslation();
  const [msg, setMsg] = useState("");
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="file" /> {t("settings.data")}</h2>
      <p className="text-xs text-slate-500">{t("settings.dataHint")}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="subtle" onClick={async () => {
          const blob = new Blob([JSON.stringify({ snapshot: await exportSnapshot(), vault: await vault.exportBlob() })], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `havruta-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        }}>{t("settings.export")}</Button>
        <label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium hover:bg-slate-50">
          {t("settings.import")}
          <input type="file" accept="application/json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { const j = JSON.parse(await f.text()); const snap = j.snapshot ?? j; await importSnapshot(snap); setMsg(t(snap.sealedGrades && !(await vault.openJSON(snap.sealedGrades)) ? "settings.importedNoGrades" : "settings.imported")); } catch (err) { setMsg(errMsg(err)); }
          }} />
        </label>
      </div>
      {msg && <Alert tone="info">{msg}</Alert>}
    </Card>
  );
}

/** The one place that deletes everything here. With a cloud it first offers to send what waits, and takes this device off the list. */
export function Danger() {
  const { t } = useTranslation(), [leave, setLeave] = useState(false), cloud = useLiveQuery(() => getKV<string | null>("cloud.active", null), [], null);
  const red = "!border-red-200 !text-red-700 hover:!bg-red-50", away = !!cloud && !isDemo();
  return (
    <Card className="space-y-3">
      <p className="text-sm text-slate-600">{t(away ? "settings.dangerCloud" : "settings.danger")}</p>
      {away ? <Button variant="subtle" className={red} onClick={() => setLeave(true)}>{t("devices.leave.title")}</Button>
        : <Button variant="subtle" className={red} onClick={async () => { if (confirm(t(isDemo() ? "demo.resetConfirm" : "settings.wipeAllConfirm"))) await (await import("../db/wipe")).wipeDevice(); }}>{t("settings.wipeAll")}</Button>}
      {leave && <Suspense fallback={null}><LeaveDialog onClose={() => setLeave(false)} /></Suspense>}
    </Card>
  );
}
