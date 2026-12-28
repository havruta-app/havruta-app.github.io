/** Settings, my devices: every device that syncs with this cloud, and what can be done about each. */
import { useLiveQuery } from "dexie-react-hooks";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cloudErrorKind } from "../cloud/errors";
import { useOnline } from "../components/hooks";
import { Alert, Button, Card, Field, formatDate, Input, Select } from "../components/ui";
import { RecoveryCode } from "../components/RecoveryKey";
import { AppIcon } from "../components/ui/AppIcons";
import { lockAll } from "./office";
import { db, getKV } from "../db/db";
import Clashes, { countClashes } from "./Clashes";
import { CLASH_PREF, type ClashPref } from "./ConflictBar";
import { getMeta, OFFICE_MINUTES, setMeta } from "./device";
import { finishCode, newCode, removeDevice, renameDevice, setThisDevice } from "./devices";
import { waitingCount } from "./local";
import { behind, emptyManifest, type DeviceRow, type DeviceType, type Manifest } from "./manifest";
import { thisDevice } from "./run";

const LeaveDialog = lazy(() => import("./LeaveDialog"));
const ICON: Record<DeviceType, string> = { desktop: "monitor", laptop: "window", tablet: "rect", phone: "phone" }, WEEK = 7 * 86_400_000, MONTH = 30 * 86_400_000;
export type DeviceState = "synced" | "waiting" | "offline" | "revoked";
/** `mine`: what is known of this device itself, which knows better than the list. */
export function stateOf(m: Manifest, id: string, now: number, mine?: { online: boolean; pending: number }): DeviceState {
  const d = m.devices[id]; if (d?.revokedAt) return "revoked";
  if (mine) return !mine.online ? "offline" : mine.pending ? "waiting" : "synced";
  if (now - d.lastSeenAt > WEEK) return "offline";
  return behind(m, id, now) ? "waiting" : "synced";
}
const TONE: Record<DeviceState, string> = { synced: "text-emerald-700", waiting: "text-amber-700", offline: "text-slate-500", revoked: "text-red-700" };

export default function MyDevices() {
  const { t, i18n } = useTranslation(), online = useOnline(), [err, setErr] = useState(""), [busy, setBusy] = useState(""), [gone, setGone] = useState(""), [leave, setLeave] = useState(false), [code, setCode] = useState(false);
  const data = useLiveQuery(async () => {
    const [me, m, pending, active] = await Promise.all([thisDevice(), getMeta<Manifest | null>("manifest", null), waitingCount(db), getKV<string | null>("cloud.active", null)]);
    return { me, m: m ?? emptyManifest(), pending, cloud: !!active && active !== "folder" };
  }, []);
  const [, again] = useState(0); useEffect(() => { const id = setInterval(() => again((n) => n + 1), 30_000); return () => clearInterval(id); }, []); // a device falls behind with time
  if (!data) return null;
  const { me, m, pending, cloud } = data, now = Date.now();
  const self: DeviceRow = { ...(m.devices[me.id] ?? { lastSeenAt: 0, lastSyncAt: 0 }), name: me.name, type: me.type, officeMode: me.officeMode };
  const list = [[me.id, self] as const, ...Object.entries(m.devices).filter(([id, d]) => id !== me.id && !d.leftAt && !(d.revokedAt && now - d.revokedAt > MONTH)).sort((a, b) => Number(!!a[1].revokedAt) - Number(!!b[1].revokedAt) || b[1].lastSeenAt - a[1].lastSeenAt)];
  const run = async (id: string, f: () => Promise<void>) => { setBusy(id); setErr(""); try { await f(); return true; } catch (e) { setErr(t(`cloud.err.${cloudErrorKind(e)}`)); return false; } finally { setBusy(""); } };
  const remove = async (id: string, name: string) => { if (confirm(t("devices.removeConfirm", { name })) && (await run(id, () => removeDevice(id)))) setGone(name); };
  return (
    <Card className="space-y-4">
      <div data-my-devices>
        <h2 className="font-semibold"><AppIcon n="monitor" /> {t("devices.title")}</h2>
        <p className="text-sm text-slate-600">{t(cloud ? "devices.intro" : "devices.introNoCloud")}</p>
      </div>
      <ul className="rows">
        {list.map(([id, d]) => {
          const mine = id === me.id, state = stateOf({ ...m, devices: { ...m.devices, [id]: d } }, id, now, mine ? { online, pending: cloud ? pending : 0 } : undefined);
          return (
            <li key={id} data-device={mine ? "this" : "other"} className="flex flex-wrap items-center gap-3 py-3">
              <span className="text-xl text-slate-600"><AppIcon n={d.officeMode ? "building" : ICON[d.type]} /></span>
              <div className="min-w-0 flex-1 basis-40">
                {d.revokedAt ? <p dir="auto" className="truncate font-medium text-slate-500">{d.name}</p> : <DeviceName key={d.name} name={d.name} label={t("devices.name")} onSave={(name) => void run(id, () => (mine ? setThisDevice({ name }) : renameDevice(id, name)))} />}
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span>{t(`devices.kind.${d.type}`)}</span>
                  {mine && <span data-this-device className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-700">{t("devices.this")}</span>}
                  {d.officeMode && <span data-office-badge className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{t("devices.office")}</span>}
                  {(cloud || !mine) && <span data-state={state} className={`font-medium ${TONE[state]}`}>{t(`devices.state.${state}`)}</span>}
                  {d.lastSyncAt > 0 && <span className="tabular-nums">{t("settings.lastSync", { date: formatDate(d.lastSyncAt, i18n.language) })}</span>}
                </p>
              </div>
              {!mine && !d.revokedAt && <Button variant="subtle" className="!border-red-200 !text-red-700" disabled={!!busy} onClick={() => void remove(id, d.name)}>{t(busy === id ? "common.loading" : "devices.remove")}</Button>}
            </li>
          );
        })}
      </ul>
      {err && <Alert tone="error">{err}</Alert>}
      {gone && <Removed name={gone} onDone={() => setGone("")} />}
      <Decide />
      {cloud && <Preference />}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" data-office className="h-4 w-4 shrink-0" checked={me.officeMode} onChange={(e) => void setThisDevice({ officeMode: e.target.checked })} />{t("devices.officeAsk")}</label>
        <p className="text-xs text-slate-500">{t("devices.officeHint")}</p>
        {me.officeMode && <Field label={t("devices.lockAfter")}><Select className="tabular-nums" value={me.lockAfter} onChange={(e) => void setThisDevice({ lockAfter: Number(e.target.value) })}>{OFFICE_MINUTES.map((n) => <option key={n} value={n}>{t("devices.minutes", { count: n })}</option>)}</Select></Field>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="subtle" onClick={lockAll}><AppIcon n="lock" /> {t("devices.lockNow")}</Button>
          <Button variant="subtle" className="!border-red-200 !text-red-700 hover:!bg-red-50" onClick={() => setLeave(true)}>{t("devices.leave.title")}</Button>
          {cloud && !code && !gone && <Button variant="subtle" onClick={() => setCode(true)}><AppIcon n="key" /> {t("devices.code.change")}</Button>}
        </div>
        {code && <NewCode dropOld={false} onDone={() => setCode(false)} />}
      </div>
      {leave && <Suspense fallback={null}><LeaveDialog onClose={() => setLeave(false)} /></Suspense>}
    </Card>
  );
}

function Decide() {
  const { t } = useTranslation(), n = useLiveQuery(countClashes, []);
  return n ? <div className="space-y-1 border-t border-slate-200 pt-4"><h3 className="text-sm font-semibold">{t("devices.clash.title")}</h3><Clashes /></div> : null;
}
function Preference() {
  const { t } = useTranslation(), pref = useLiveQuery(() => getMeta<ClashPref>(CLASH_PREF, "keep_both_banner"), []);
  return <div className="border-t border-slate-200 pt-4"><Field label={t("devices.clash.pref")} hint={t("devices.clash.prefHint")}><Select data-clash-pref value={pref ?? "keep_both_banner"} onChange={(e) => void setMeta(CLASH_PREF, e.target.value)}>{(["keep_both_banner", "auto_open_compare"] as const).map((x) => <option key={x} value={x}>{t(`devices.clash.pref_${x}`)}</option>)}</Select></Field></div>;
}
function DeviceName({ name, label, onSave }: { name: string; label: string; onSave: (n: string) => void }) {
  const [v, setV] = useState(name);
  return <Input dir="auto" aria-label={label} maxLength={60} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { const n = v.trim(); if (!n) setV(name); else if (n !== name) onSave(n); }} style={{ background: "transparent", marginInlineStart: -5 }} className="!border-transparent !px-1 font-medium text-base sm:text-sm" />;
}

/** After a removal: a new code, for a device that was lost. */
function Removed({ name, onDone }: { name: string; onDone: () => void }) {
  const { t } = useTranslation(), [open, setOpen] = useState(false);
  return (
    <div data-removed className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <p>{t("devices.removedNow", { name })}</p>
      {open ? <NewCode dropOld onDone={onDone} /> : <div className="flex flex-wrap gap-2"><Button onClick={() => setOpen(true)}><AppIcon n="key" /> {t("devices.code.offer")}</Button><Button variant="ghost" onClick={onDone}>{t("devices.code.skip")}</Button></div>}
    </div>
  );
}
/** The new code; then the cloud is sealed again, and the new recovery key waits until the student has kept it, whatever happened with the cloud. */
function NewCode({ dropOld, onDone }: { dropOld: boolean; onDone: () => void }) {
  const { t } = useTranslation(), [a, setA] = useState(""), [b, setB] = useState(""), [drop, setDrop] = useState(dropOld), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [key, setKey] = useState(""), [kept, setKept] = useState(false), [old, setOld] = useState<Awaited<ReturnType<typeof finishCode>> | null>(null);
  const active = useLiveQuery(() => getKV<string | null>("cloud.active", null), [], null);
  const finish = async () => { setBusy(true); setErr(""); try { setOld(await finishCode({ dropOld: drop })); } catch (x) { console.warn("new code", x); setErr(`${t(drop ? "devices.code.notDropped" : "devices.code.later")} ${t(`cloud.err.${cloudErrorKind(x)}`)}`); } finally { setBusy(false); } };
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(""); if (a.length < 6) return setErr(t("lock.tooShort")); if (a !== b) return setErr(t("lock.mismatch"));
    setBusy(true); try { setKey(await newCode(a)); } catch (x) { console.warn("new code", x); setErr(t("devices.code.failed")); setBusy(false); return; }
    setA(""); setB(""); await finish();
  }
  if (key) return (
    <div data-new-code className="space-y-3">
      {busy ? <p role="status">{t("devices.code.sealing")}</p> : err ? <><Alert tone="error">{err}</Alert><Button variant="subtle" onClick={() => void finish()}>{t("devices.far.again")}</Button></> : <Alert tone="success">{t("devices.code.done")}{drop && old && old !== "kept" ? ` ${t(`devices.code.old_${old}`)}` : ""}</Alert>}
      {kept ? <Button variant="subtle" disabled={busy} onClick={onDone}>{t("common.close")}</Button> : <><p className="font-semibold">{t("devices.code.recovery")}</p><RecoveryCode code={key} onSaved={() => setKept(true)} /></>}
    </div>
  );
  return (
    <form data-new-code onSubmit={(e) => void save(e)} className="space-y-3 text-sm">
      <p className="text-xs text-slate-600">{t("devices.code.hint")}</p>
      <Field label={t("devices.code.next")}><Input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} className="text-base sm:text-sm" /></Field>
      <Field label={t("lock.confirm")}><Input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} className="text-base sm:text-sm" /></Field>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" data-drop-old className="h-4 w-4 shrink-0" checked={drop} disabled={busy} onChange={(e) => setDrop(e.target.checked)} />{t("devices.code.drop")}</label>
      <p className="text-xs text-slate-600">{t("devices.code.dropHint")}{active === "dropbox" || active === "onedrive" ? ` ${t("devices.code.dropBin")}` : ""}</p>
      {err && <Alert tone="error">{err}</Alert>}
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{t(busy ? "common.loading" : "devices.code.save")}</Button><Button variant="ghost" disabled={busy} onClick={onDone}>{t("common.cancel")}</Button></div>
    </form>
  );
}
