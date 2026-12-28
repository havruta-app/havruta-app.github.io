/** Where the notebooks are besides this device: a folder on the computer, and the student's cloud for the phone. */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../../db/db";
import { BOOKS_ON, BOOKS_STATE, cloudMap, settleCloud, turnBooks } from "../../notes/cloudBooks";
import { connectDisk, disconnectDisk, diskSupported, getDisk, putBack, runDisk, settleClash, type DiskMap, type DiskState } from "../../notes/disk";
import { hash } from "../../notes/mirror";
import { toast } from "../fx";
import { go } from "../hooks";
import { Modal } from "../Modal";
import { OverflowMenu } from "../OverflowMenu";
import { Alert, Button, formatDate } from "../ui";
import { AppIcon } from "../ui/AppIcons";

interface Cloud { id: string; name: string; can: boolean }
export function useDisk() {
  const disk = useLiveQuery(() => getDisk().catch(() => null), []), state = useLiveQuery(() => getKV<DiskState | null>("cloud.notesdisk.state", null), []);
  return { disk, state };
}
/** The connected cloud, and whether the notebooks go there. */
export function useCloudBooks() {
  const on = useLiveQuery(() => getKV<boolean>(BOOKS_ON, false), []), state = useLiveQuery(() => getKV<DiskState | null>(BOOKS_STATE, null), []), last = useLiveQuery(() => getKV<number>("cloud.lastSync", 0), []), [cloud, setCloud] = useState<Cloud | null>();
  useEffect(() => { let up = true; void import("../../cloud").then(async (c) => { const p = await c.activeProvider(), me = p && (await p.connected()); if (up) setCloud(p && me ? { id: p.id, name: p.name, can: !!p.books } : null); }).catch(() => up && setCloud(null)); return () => { up = false; }; }, [last]);
  return { on: !!on && !!cloud?.can, cloud, state };
}

/** Reads the folder when the notebooks open and on every return to the window. */
export function useDiskWatch() {
  useEffect(() => {
    let id = 0; const run = () => { if (document.visibilityState !== "visible") return; clearTimeout(id); id = window.setTimeout(() => { void runDisk().catch(() => {}); }, 250); };
    if (!diskSupported()) return; run(); addEventListener("focus", run); document.addEventListener("visibilitychange", run);
    return () => { clearTimeout(id); removeEventListener("focus", run); document.removeEventListener("visibilitychange", run); };
  }, []);
}
/** Both places, now. */
export function useSyncAll() {
  const { t } = useTranslation(), [busy, setBusy] = useState(false), { on } = useCloudBooks();
  const run = async (o: { all?: boolean } = {}) => {
    setBusy(true); let read = 0, wrote = 0, bad = "";
    try {
      const disk = await getDisk().catch(() => null); // as it is now: it may have been connected a moment ago, by the same click
      if (disk) { const r = await runDisk({ ...o, ask: true }); if (!r) bad = "disk.denied"; else { if (r.failed) bad = "disk.failed"; read += r.added + r.updated; wrote += r.written; } }
      if (on) try { const { activeProvider, syncNow } = await import("../../cloud"), p = await activeProvider(); if (p) { const r = await syncNow(p); if (r.booksError) bad ||= "books.cloudFailed"; else if (r.books) { read += r.books.added + r.books.updated; wrote += r.books.written; } if (disk && r.books) await runDisk(); } } catch { bad ||= "books.cloudFailed"; }
      toast(bad ? t(bad) : t("disk.done", { read, wrote }), 5000);
    } finally { setBusy(false); }
  };
  return { busy, run };
}

/** The browser forgets its permission when it is closed: one click brings it back. */
export function RenewBar() {
  const { t } = useTranslation(), { disk, state } = useDisk(), { busy, run } = useSyncAll();
  const c = useCloudBooks(), failed = (!!disk && !!state?.failed) || (c.on && !!c.state?.failed);
  if (disk && !state?.locked && failed || !disk && failed) return <div data-sync-failed><Alert tone="warn"><div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 basis-48">{t(disk && state?.failed ? "disk.failed" : "books.cloudFailed")}</span><Button onClick={() => void run()} disabled={busy}><AppIcon n="refresh" /> {t("books.retry")}</Button></div></Alert></div>;
  return disk && state?.locked ? <div data-renew><Alert tone="warn"><div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 basis-48">{t("books.locked")} <bdi>{disk.name}</bdi></span><Button onClick={() => void run()} disabled={busy}><AppIcon n="lock" /> {t("disk.renew")}</Button></div></Alert></div> : null;
}

/** One line that says where everything is, and opens the rest. */
export function SyncPill() {
  const { t } = useTranslation(), [open, setOpen] = useState(false), { disk, state } = useDisk(), c = useCloudBooks(), { busy, run } = useSyncAll();
  const bad = state?.failed || (c.on && c.state?.failed), clash = (disk ? state?.clashes ?? 0 : 0) + (c.on ? c.state?.clashes ?? 0 : 0), kind = busy ? "busy" : disk && state?.locked ? "locked" : bad ? "failed" : clash ? "clash" : disk && c.on ? "both" : disk ? "disk" : c.on ? "cloud" : "device";
  return <>
    <span className="bk-sync"><button type="button" data-sync-pill={kind} onClick={() => setOpen(true)} aria-haspopup="dialog" className="act"><AppIcon n={kind === "device" ? "lock" : kind === "cloud" ? "cloud" : kind === "disk" || kind === "both" ? "folderOpen" : kind === "busy" ? "refresh" : "alert"} /> <span className="truncate">{t(`books.pill.${kind}`, { name: disk?.name ?? "", cloud: c.cloud?.name ?? "", count: clash })}</span></button>
      {(disk || c.on) && <button type="button" data-sync-now disabled={busy} onClick={() => void run()} className="act" title={t("books.syncNow")} aria-label={t("books.syncNow")}><AppIcon n="refresh" /></button>}</span>
    {open && <Modal title={t("books.syncTitle")} onClose={() => setOpen(false)}><DiskBar /></Modal>}
  </>;
}

export function DiskBar() {
  const { t, i18n } = useTranslation(), { disk, state } = useDisk(), c = useCloudBooks(), { busy, run } = useSyncAll(), [turning, setTurning] = useState(false);
  const connect = async () => { try { await connectDisk(); await run(); } catch (e) { if ((e as DOMException).name !== "AbortError") toast(t((e as Error).message === "FOLDER_PERMISSION" ? "disk.denied" : "disk.failed"), 5000); } };
  const toCloud = () => { sessionStorage.setItem("havruta.scrollTo", "set-cloud"); go("settings"); };
  const turn = async (on: boolean, all = false) => { setTurning(true); try { await turnBooks(on, all); } catch { toast(t("books.cloudFailed"), 6000); } finally { setTurning(false); } };
  if (disk === undefined) return null;
  const locked = !!state?.locked, at = (s?: DiskState | null) => (s?.at ? t("settings.lastSync", { date: formatDate(s.at, i18n.language) }) : "");
  const notes = (s: DiskState | null | undefined, all: () => void) => <>
    {s?.failed && <p className="text-xs text-red-700">{t(s === state ? "disk.failed" : "books.cloudFailed")}</p>}
    {!!s?.clashes && <p className="text-xs text-amber-800"><AppIcon n="alert" /> {t("disk.clashes", { count: s.clashes })}</p>}
    {!!s?.skipped && <p className="text-xs text-slate-600">{t("books.skipped", { count: s.skipped })}</p>}
    {!!s?.older && <p className="text-xs text-slate-600">{t("books.older", { count: s.older })} <button type="button" data-write-all className="font-medium text-brand-700 underline" onClick={all}>{t("disk.writeAll")}</button></p>}
  </>;
  return (
    <div className="dk">
      <section className="dk-part" data-disk={!diskSupported() ? "none" : !disk ? "off" : locked ? "locked" : "on"}>
        <h3><AppIcon n="folder" /> {t("books.onComputer")}</h3>
        {!diskSupported() ? <p className="text-xs text-slate-600">{t("books.noFolder")}</p> : !disk ? <><p className="text-xs text-slate-600">{t("disk.connectHint")}</p><button type="button" onClick={() => void connect()} disabled={busy} className="act"><AppIcon n="folderOpen" /> {t("disk.connect")}</button></>
          : locked ? <Button onClick={() => void run()} disabled={busy}><AppIcon n="lock" /> {t("disk.renew")}</Button> : <>
            <div className="dk-row"><span className={`min-w-0 flex-1 truncate ${state?.failed ? "text-red-700" : "text-emerald-800"}`} title={disk.name}><AppIcon n={state?.failed ? "alert" : "check"} /> <bdi>{disk.name}</bdi> <small className="text-slate-500">{at(state)}</small></span>
              <OverflowMenu label={t("disk.menu")} items={[{ icon: "refresh", label: t("disk.again"), run: () => void run() }, { icon: "upload", label: t("disk.writeAll"), run: () => void run({ all: true }) }, { icon: "x", label: t("disk.disconnect"), run: () => void disconnectDisk().then(() => toast(t("disk.disconnected"), 5000)) }]} /></div>{notes(state, () => void run({ all: true }))}</>}
      </section>
      <section className="dk-part" data-cloud-books={c.on ? "on" : "off"}>
        <h3><AppIcon n="cloud" /> {t("books.inCloud")}</h3>
        {!c.cloud ? <p className="text-xs text-slate-600">{t("disk.cloudOff")} <button type="button" onClick={toCloud} className="font-medium text-brand-700 underline">{t("notesStatus.phone.connect")}</button></p>
          : !c.cloud.can ? <p className="text-xs text-slate-600">{t("books.cloudFolder")}</p> : <>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={c.on} disabled={turning} onChange={(e) => void turn(e.target.checked)} />{t("books.cloudOn", { name: c.cloud.name })}</label>
            <p className="text-xs text-slate-600">{t("books.cloudHint")} <bdi dir="ltr">Havruta/Notebooks</bdi></p>
            {c.cloud.id === "gdrive" && <p className="text-xs text-slate-600">{t("books.driveHint")}</p>}
            {c.on && <><p role="status" className="text-xs text-slate-600">{turning ? t("books.pill.busy") : at(c.state)}</p>{notes(c.state, () => void turn(true, true))}</>}</>}
      </section>
      {(disk || c.on) && <Button onClick={() => void run()} disabled={busy}><AppIcon n="refresh" /> {t(busy ? "books.pill.busy" : "books.syncNow")}</Button>}
      <p className="text-xs text-slate-500">{t("books.neverDeletes")}</p>
    </div>
  );
}

/** For the open note: where is it, and the choice when both sides changed. */
export function useNoteFile(id: string, body: string) {
  const mark = useMemo(() => hash(body), [body]); // "saved there" is said only of the text that is there
 
  const { disk, state } = useDisk(), map = useLiveQuery(() => getKV<DiskMap>("cloud.notesdisk.map", {}), []), on = useLiveQuery(() => getKV<boolean>(BOOKS_ON, false), []), there = useLiveQuery(() => cloudMap(), []);
  const rec = disk ? map?.[id] : undefined, far = on ? there?.[id] : undefined, clash = rec?.clash ? ("disk" as const) : far?.clash ? ("cloud" as const) : null;
  return { name: rec && !rec.off && !rec.clash && rec.hash === mark && !state?.locked ? disk!.name : null, cloud: !!far && !far.off && !far.clash && far.hash === mark, clash, path: clash === "cloud" ? far!.path : rec?.path, off: !!rec?.off && !state?.locked,
    /** Why it is not in the folder although one is connected. */ bad: disk && state?.locked ? ("locked" as const) : disk && state?.failed ? ("failed" as const) : null };
}
/** Where the open note is kept, in words that can't be read two ways. A failure is amber, with the button that fixes it. */
export function SavedAt({ dirty, file, at }: { dirty: boolean; file: ReturnType<typeof useNoteFile>; at: string }) {
  const { t } = useTranslation(), { busy, run } = useSyncAll(), place = file.name ? "disk" : file.cloud ? "cloud" : "device";
  if (dirty) return <p role="status" className="nb-pill"><AppIcon n="hourglass" /> {t("notes.saving")}</p>;
  if (file.bad && place === "device") return <p role="status" className="nb-pill" data-bad><AppIcon n="alert" /> <span data-sync="device">{t("books.saved.here")}</span> <button type="button" disabled={busy} onClick={() => void run()} data-retry>{t(file.bad === "locked" ? "disk.renew" : "books.retry")}</button></p>;
  return <p role="status" className="nb-pill" data-place={place} title={at}><AppIcon n={place === "device" ? "lock" : "check"} /> <span data-sync={place} className="truncate">{t(place === "disk" ? "books.saved.disk" : place === "cloud" ? "books.saved.cloud" : "books.saved.here", { name: file.name ?? "" })}</span></p>;
}
export function ClashBar({ id, path, cloud }: { id: string; path?: string; cloud?: boolean }) {
  const { t } = useTranslation(), pick = (keep: "disk" | "mine") => void (cloud ? settleCloud(id, keep) : settleClash(id, keep)).catch(() => toast(t("disk.failed"), 5000));
  return <Alert tone="warn"><p>{t("disk.clash")} <bdi className="break-words">{path}</bdi></p><p className="mt-2 flex flex-wrap gap-2"><Button variant="subtle" className="text-xs" onClick={() => pick("disk")}>{t(cloud ? "books.takeCloud" : "disk.takeDisk")}</Button><Button variant="subtle" className="text-xs" onClick={() => pick("mine")}>{t("disk.keepMine")}</Button></p></Alert>;
}
/** The file is gone from the folder: what is here stays, and can be written there again. */
export function GoneBar({ id }: { id: string }) {
  const { t } = useTranslation();
  return <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600" data-gone><AppIcon n="alert" /> {t("books.gone")} <button type="button" className="act" onClick={() => void putBack(id)}>{t("books.writeAgain")}</button></p>;
}
