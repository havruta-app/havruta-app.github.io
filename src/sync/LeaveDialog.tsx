/** "Disconnect and delete everything from this computer": what will happen, and first whether to send what is waiting. */
import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cloudErrorKind } from "../cloud/errors";
import { Modal } from "../components/Modal";
import { Alert, Button } from "../components/ui";
import { getKV } from "../db/db";
import { leaveDevice, NotSent } from "./devices";

export default function LeaveDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(), [flush, setFlush] = useState(true), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const cloud = useLiveQuery(() => getKV<string | null>("cloud.active", null), [], null);
  async function run() {
    setBusy(true); setErr("");
    try { await leaveDevice({ flush: !!cloud && flush }); }
    catch (e) { const why = e instanceof NotSent ? e.why : e, kind = cloudErrorKind(why); setErr(t("devices.leave.notSent", { why: kind === "unknown" ? "" : t(`cloud.err.${kind}`) })); setBusy(false); }
  }
  return (
    <Modal title={t("devices.leave.title")} onClose={() => { if (!busy) onClose(); }}>
      <div data-leave-dialog className="space-y-3 text-sm text-slate-700">
        <p>{t(cloud ? "devices.leave.body" : "devices.leave.bodyNoCloud")}</p>
        {cloud && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-4 w-4 shrink-0" checked={flush} disabled={busy} onChange={(e) => setFlush(e.target.checked)} />{t("devices.leave.flush")}</label>}
        {cloud && !flush && <Alert tone="warn">{t("devices.leave.noFlush")}</Alert>}
        {err && <Alert tone="error">{err}</Alert>}
        {cloud === "gdrive" && <p className="text-xs text-slate-500">{t("devices.leave.google")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void run()}>{t(busy ? (flush && cloud ? "common.syncing" : "common.loading") : "devices.leave.go")}</Button>
          <Button variant="subtle" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        </div>
      </div>
    </Modal>
  );
}
