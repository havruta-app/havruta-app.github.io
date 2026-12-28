/** How the sync is doing, in one quiet word in the header, and what can be done about it. Stands in for the online dot once there is something to sync with. */
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { activeProvider, syncNow } from "../cloud";
import { warmGoogle } from "../cloud/gdrive";
import { cloudErrorKind } from "../cloud/errors";
import { useOnline } from "../components/hooks";
import { Button, formatDate } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import { useFocusTrap } from "../components/useFocusTrap";
import { lockAll } from "./office";
import { db, getKV } from "../db/db";
import Clashes, { countClashes } from "./Clashes";
import { CHECK, getMeta } from "./device";
import { filesOnWay, waitingCount } from "./local";
import type { Status } from "./run";

const LeaveDialog = lazy(() => import("./LeaveDialog"));
type Kind = "conflict" | "synced" | "syncing" | "pending" | "offline" | "error" | "paused" | "foreign" | "office";
const LOOK: Record<Kind, [icon: string, tone: string]> = {
  synced: ["cloud", "text-emerald-700"], syncing: ["refresh", "text-slate-600"], pending: ["upload", "text-slate-600"], offline: ["cloud", "text-amber-700"],
  error: ["alert", "text-amber-700"], paused: ["pause", "text-amber-700"], foreign: ["key", "text-amber-700"], conflict: ["layers", "text-amber-700"], office: ["building", "text-slate-600"],
};
export const toDevices = (id = "set-devices") => { sessionStorage.setItem("havruta.scrollTo", id); location.hash = "#/settings"; };

export default function SyncPill({ compact, children }: { compact?: boolean; children: ReactNode }) {
  const { t, i18n } = useTranslation(), online = useOnline(), [open, setOpen] = useState(false), [leave, setLeave] = useState(false), at = useRef<HTMLButtonElement>(null);
  const d = useLiveQuery(async () => {
    const [active, status, pending, office, last, check, files, big] = await Promise.all([getKV<string | null>("cloud.active", null), getMeta<Status | null>("status", null), waitingCount(db), getMeta("officeMode", false), getKV("cloud.lastSync", 0), getMeta(CHECK, 0), filesOnWay(db), getMeta("filesSkipped", 0)]), clashes = await countClashes();
    return { active, cloud: !!active && active !== "folder" && !!status, status, pending, office, last, check, clashes, files, big };
  }, []);
  const [slow, setSlow] = useState(false), going = d?.status?.state === "syncing"; // most take a moment: only a longer one is worth saying
  useEffect(() => { const id = setTimeout(() => setSlow(going), going ? 700 : 0); return () => clearTimeout(id); }, [going]);
  if (!d || (!d.cloud && !d.office)) return <>{children}</>;
  const s = d.status?.state, kind: Kind = !d.cloud ? "office" : !online ? "offline" : d.check ? "paused" : s === "foreign" || s === "paused" || s === "error" ? s : slow && going ? "syncing" : d.clashes ? "conflict" : d.pending ? "pending" : "synced";
  const google = kind === "paused" && !d.check && d.active === "gdrive"; // its hour is over
  const word = t(`devices.pill.${kind}`, { n: kind === "conflict" ? d.clashes : d.pending }), [icon, tone] = LOOK[kind];
  return (
    <>
      {d.office && !compact && <span data-office-mark className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{t("devices.office")}</span>}
      <button ref={at} type="button" data-sync-pill={kind} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} title={word} aria-label={`${t("devices.pill.title")}: ${word}${d.office ? `, ${t("devices.office")}` : ""}`}
        className={`flex items-center justify-center gap-1.5 rounded-xl tabular-nums transition hover:bg-slate-100 ${compact ? "h-11 min-w-8 text-lg" : "min-h-9 px-2 font-medium"} ${tone}`}>
        <AppIcon n={compact && d.office && kind === "synced" ? "building" : icon} />{!compact && <span>{word}</span>}{compact && (kind === "pending" || kind === "conflict") && <span className="text-xs">{kind === "pending" ? d.pending : d.clashes}</span>}
      </button>
      {open && <Panel at={at.current!} onClose={() => setOpen(false)} title={word}>
        {d.last > 0 && d.cloud && <p className="text-xs text-slate-500 tabular-nums">{t("settings.lastSync", { date: formatDate(d.last, i18n.language) })}</p>}
        {d.check ? <p className="text-sm text-slate-700">{t("devices.pill.checkWhy")}</p> : google ? <p className="text-sm text-slate-700">{t("devices.pill.googleWhy")}</p> : <Why kind={kind} status={d.status} />}
        {d.cloud && d.files && <p data-files-way className="text-sm text-slate-700 tabular-nums">{t("devices.pill.files", d.files)}</p>}
        {d.cloud && d.big > 0 && <p className="text-xs text-slate-500 tabular-nums">{t("devices.pill.filesBig", { count: d.big })}</p>}
        <Clashes onGo={() => setOpen(false)} />
        {d.cloud && kind !== "foreign" && <SyncButton quiet={kind === "conflict"} google={google} />}
        <Button variant="subtle" className="w-full" onClick={() => { setOpen(false); toDevices(kind !== "foreign" ? undefined : d.active === "gdrive" ? "set-google" : "set-cloud"); }}>{t(kind === "foreign" ? "devices.pill.enterCode" : "devices.title")}</Button>
        {d.office && <div className="space-y-2 border-t border-slate-200 pt-3">
          <p className="text-xs font-medium text-slate-600">{t("devices.office")}</p>
          <Button variant="subtle" className="w-full" onClick={lockAll}><AppIcon n="lock" /> {t("devices.lockNow")}</Button>
          <Button variant="subtle" className="w-full !border-red-200 !text-red-700" onClick={() => { setOpen(false); setLeave(true); }}>{t("devices.wipeShort")}</Button>
        </div>}
      </Panel>}
      {leave && <Suspense fallback={null}><LeaveDialog onClose={() => setLeave(false)} /></Suspense>}
    </>
  );
}
function Why({ kind, status }: { kind: Kind; status: Status | null }) {
  const { t } = useTranslation(), said = kind === "error" ? t(`cloud.err.${cloudErrorKind(new Error(status?.error ?? ""))}`) : kind === "paused" || kind === "foreign" || kind === "offline" ? t(`devices.pill.${kind}Why`) : status?.bad?.length ? t("devices.pill.bad") : "";
  return said ? <p className="text-sm text-slate-700">{said}</p> : null;
}
function SyncButton({ quiet, google }: { quiet: boolean; google: boolean }) {
  const { t } = useTranslation(), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { if (google) warmGoogle(); }, [google]); // ready before the click, so the window opens at once
  const run = async () => { setBusy(true); setErr(""); try { const p = await activeProvider(); if (p) await syncNow(p); } catch (e) { setErr(t(`cloud.err.${cloudErrorKind(e)}`)); } finally { setBusy(false); } };
  return <><Button variant={quiet ? "subtle" : "primary"} className="w-full" disabled={busy} onClick={() => void run()}>{t(busy ? "common.syncing" : google ? "devices.pill.renew" : "settings.syncNow")}</Button>{err && <p role="alert" className="text-xs text-red-700">{err}</p>}</>;
}
/** Under its button, inside the screen at any width. */
function Panel({ at, title, onClose, children }: { at: HTMLElement; title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ top: 0, left: 0 });
  useFocusTrap(box, true, onClose);
  useLayoutEffect(() => {
    const put = () => { const r = at.getBoundingClientRect(), w = box.current!.offsetWidth, h = box.current!.offsetHeight; setPos({ top: Math.max(8, Math.min(r.bottom + 6, innerHeight - h - 8)), left: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) }); };
    put(); addEventListener("resize", put); return () => removeEventListener("resize", put);
  }, [at]);
  return createPortal(
    <div className="fixed inset-0 z-50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} data-sync-panel tabIndex={-1} style={{ position: "fixed", ...pos, width: "min(18rem, calc(100vw - 16px))" }} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-start shadow-xl">
        <p className="font-semibold text-slate-900 tabular-nums">{title}</p>{children}
      </div>
    </div>, document.body);
}
