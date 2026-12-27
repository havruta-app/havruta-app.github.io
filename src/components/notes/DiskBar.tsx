/** Where the notebook's files are besides this device: a folder on the computer, or the student's cloud on a phone. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../../db/db";
import { connectDisk, disconnectDisk, diskSupported, getDisk, runDisk, settleClash, type DiskMap, type DiskState } from "../../notes/disk";
import { useCloudFiles } from "../../notes/toPhone";
import { go } from "../hooks";
import { toast } from "../fx";
import { Alert, Button } from "../ui";
import { OverflowMenu } from "../OverflowMenu";
import { AppIcon } from "../ui/AppIcons";

export function useDisk() {
  const disk = useLiveQuery(() => getDisk().catch(() => null), []), state = useLiveQuery(() => getKV<DiskState | null>("cloud.notesdisk.state", null), []);
  return { disk, state };
}

/** Reads the folder when the notebook opens and on every return to the window. */
export function useDiskWatch() {
  useEffect(() => {
    if (!diskSupported()) return;
    const run = () => { if (document.visibilityState === "visible") void runDisk().catch(() => {}); };
    run(); addEventListener("focus", run); document.addEventListener("visibilitychange", run);
    return () => { removeEventListener("focus", run); document.removeEventListener("visibilitychange", run); };
  }, []);
}

export function DiskBar() {
  const { t } = useTranslation();
  const { disk, state } = useDisk(), cloud = useCloudFiles();
  const [busy, setBusy] = useState(false);
  const run = async (o: { all?: boolean } = {}) => { setBusy(true); try { const r = await runDisk({ ...o, ask: true }); toast(!r ? t("disk.denied") : r.failed ? t("disk.failed") : t("disk.done", { read: r.added + r.updated, wrote: r.written }), 5000); } finally { setBusy(false); } };
  const connect = async () => { try { await connectDisk(); await run(); } catch (e) { if ((e as DOMException).name !== "AbortError") toast(t((e as Error).message === "FOLDER_PERMISSION" ? "disk.denied" : "disk.failed"), 5000); } };
  const toCloud = () => { sessionStorage.setItem("havruta.scrollTo", "set-cloud"); go("settings"); };
  if (disk === undefined) return null;
  const line = cloud && <p className="dk-cloud">{cloud.connected ? <><AppIcon n="cloud" /> {t("disk.cloudOn")}</> : <><AppIcon n="cloud" /> <span>{t("disk.cloudOff")} <button type="button" onClick={toCloud} className="font-medium text-brand-700 underline">{t("notesStatus.phone.connect")}</button></span></>}</p>;
  if (!diskSupported()) return <div className="dk" data-disk="none">{line}</div>;
  if (!disk) return <div className="dk" data-disk="off"><button type="button" onClick={() => void connect()} disabled={busy} title={t("disk.connectHint")} className="act w-full text-start"><AppIcon n="folderOpen" /> {t("disk.connect")}</button>{line}</div>;
  const locked = !!state?.locked;
  return (
    <div className="dk" data-disk={locked ? "locked" : "on"}>
      {locked ? <Button className="w-full" onClick={() => void run()} disabled={busy}><AppIcon n="lock" /> {t("disk.renew")}</Button> : (
        <div className="dk-row"><span className={`min-w-0 flex-1 truncate ${state?.failed ? "text-red-700" : "text-emerald-800"}`} title={disk.name}><AppIcon n={state?.failed ? "alert" : "folderOpen"} /> <bdi>{disk.name}</bdi></span>
          <OverflowMenu label={t("disk.menu")} items={[{ icon: "refresh", label: t("disk.again"), run: () => void run() }, { icon: "upload", label: t("disk.writeAll"), run: () => void run({ all: true }) }, { icon: "x", label: t("disk.disconnect"), run: () => void disconnectDisk().then(() => toast(t("disk.disconnected"), 5000)) }]} /></div>
      )}
      {!locked && state?.failed && <p className="text-xs text-red-700">{t("disk.failed")}</p>}
      {!locked && !!state?.clashes && <p className="text-xs text-amber-800"><AppIcon n="alert" /> {t("disk.clashes", { count: state.clashes })}</p>}
      {line}
    </div>
  );
}

/** For the open note: is it in the folder, and the choice when both sides changed. */
export function useNoteFile(id: string) {
  const { disk, state } = useDisk(), map = useLiveQuery(() => getKV<DiskMap>("cloud.notesdisk.map", {}), []);
  const rec = disk ? map?.[id] : undefined;
  return { name: rec && !rec.off && !rec.clash && !state?.locked ? disk!.name : null, clash: !!rec?.clash, path: rec?.path };
}
export function ClashBar({ id, path }: { id: string; path?: string }) {
  const { t } = useTranslation();
  return <Alert tone="warn"><p>{t("disk.clash")} <bdi className="break-words">{path}</bdi></p><p className="mt-2 flex flex-wrap gap-2"><Button variant="subtle" className="text-xs" onClick={() => void settleClash(id, "disk")}>{t("disk.takeDisk")}</Button><Button variant="subtle" className="text-xs" onClick={() => void settleClash(id, "mine")}>{t("disk.keepMine")}</Button></p></Alert>;
}
