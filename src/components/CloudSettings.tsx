import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { cloudErrorKind } from "../cloud/errors";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { getKV, setKV } from "../db/db";
import { PDFS_ON, type PdfsState } from "../cloud/pdfs";
import { FILES_ON, type FilesResult } from "../cloud/files";
import { PROVIDERS, activeProvider, FOREIGN, hasVault, setActiveProvider, syncNow, type CloudProvider, type ProviderId } from "../cloud";
import { resetOneDrive } from "../cloud/onedrive";
import { Alert, Button, Card, Field, Input, errMsg, formatDate } from "./ui";
import { track } from "../usageLazy";
import { AppIcon } from "./ui/AppIcons";

const JoinVault = lazy(() => import("./JoinVault"));
const CONFIG_KEYS: Partial<Record<ProviderId, string>> = { onedrive: "settings.msalClientId", gdrive: "settings.googleClientId", dropbox: "settings.dropboxAppKey" };

export function providerLabel(p: CloudProvider, t: TFunction) {
  return p.id === "folder" ? t("cloud.folderName") : p.name;
}

interface State { available: boolean; account: string | null }

export function CloudSettings() {
  const { t, i18n } = useTranslation();
  const [states, setStates] = useState<Record<string, State>>({});
  const [selected, setSelected] = useState<ProviderId | null>(null);
  const [last, setLast] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [syncVault, setSyncVault] = useState(true);
  const [autoSync, setAutoSync] = useState(true);
  const [files, setFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);

  const [join, setJoin] = useState(false);
  const foreign = useLiveQuery(() => getKV<string | null>(FOREIGN, null), [], null);

  const refresh = useCallback(async () => {
    const entries = await Promise.all(PROVIDERS.map(async (p) => [p.id, { available: await p.available(), account: await p.connected() }] as const));
    setStates(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    void refresh();
    activeProvider().then((p) => setSelected(p?.id ?? null));
    getKV<number>("cloud.lastSync", 0).then(setLast);
    getKV<string | null>("cloud.lastError", null).then(setLastError);
    getKV<boolean>("settings.syncVault", true).then(setSyncVault);
    getKV<boolean>("settings.autoSync", true).then(setAutoSync);
    getKV<boolean>(FILES_ON, false).then(setFiles);
  }, [refresh]);

  const p = PROVIDERS.find((x) => x.id === selected) ?? null;
  // Stored as "provider|message" by the background sync (older builds stored only the message).
  const [lastFor, lastMsg] = lastError?.includes("|") ? lastError.split("|", 2) as [string, string] : [p?.id, lastError];
  const clearLast = () => { setLastError(null); void setKV("cloud.lastError", null); };
  const st = p ? states[p.id] : undefined;

  const filesText = (f?: FilesResult) => !f ? "" : [f.up && t("cloud.files.up", { count: f.up }), f.down && t("cloud.files.down", { count: f.down }), f.gone && t("cloud.files.gone", { count: f.gone }), f.skipped && t("cloud.files.skipped", { count: f.skipped })].filter(Boolean).map((x) => ` ${x}`).join("");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) {
      const kind = cloudErrorKind(e);
      if (kind === "unknown") console.warn("cloud error", errMsg(e)); // details for debugging only, never shown raw
      setMsg({ tone: kind === "cancelled" ? "info" : "error", text: kind === "cancelled" && p?.id === "onedrive" ? `${t("cloud.err.cancelled")} ${t("cloud.onedriveClosed")}` : t(`cloud.err.${kind}`) });
    } finally { setBusy(false); void refresh(); }
  };

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold"><AppIcon n="cloud" /> {t("cloud.title")}</h2>
        <p className="text-sm text-slate-600">{t("cloud.intro")}</p>
      </div>
      <div role="radiogroup" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {PROVIDERS.map((x) => {
          const s = states[x.id];
          const on = selected === x.id;
          return (
            <button key={x.id} role="radio" aria-checked={on} onClick={async () => { setSelected(x.id); setMsg(null); await setActiveProvider(x.id); }}
              className={`rounded-xl border p-3 text-start transition ${on ? "border-brand-700 bg-brand-50 ring-2 ring-brand-100" : "border-slate-200 bg-white hover:border-slate-400"}`}>
              <div className="font-medium"><AppIcon n={x.id === "folder" ? "folder" : "cloud"} /> {providerLabel(x, t)}</div>
              <div className="text-xs text-slate-500">
                {s?.account ? <><AppIcon n="check" /> {s.account}</> : s && !s.available ? t("cloud.notSetUp") : t(`cloud.desc.${x.id}`)}
              </div>
            </button>
          );
        })}
      </div>

      {p && st && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4">
          {!st.available ? (
            <>
              <Alert tone="warn">{p.id === "folder" ? t("cloud.folderUnsupported") : p.id === "onedrive" ? t("cloud.onedriveNotSetUp") : t("cloud.notSetUpLong", { name: p.name })}</Alert>
              {p.id === "onedrive" && <Alert tone="info">{t("cloud.onedriveFolderTip")}</Alert>}
            </>
          ) : st.account ? (
            <>
              <p className="text-sm">{t("cloud.connectedAs", { account: st.account })}</p>
              {lastFor === p.id && lastMsg && lastMsg !== "FOLDER_PERMISSION" && <Alert tone="warn">{t("cloud.err.autoFailed")} {t(`cloud.err.${cloudErrorKind(new Error(lastMsg))}`)}</Alert>}
              {lastFor === p.id && lastMsg === "FOLDER_PERMISSION" && p.id === "folder" && (
                <Alert tone="warn"><AppIcon n="folder" /> {t("cloud.folderRenewHint")}{" "}
                  <Button variant="subtle" disabled={busy} onClick={() => run(async () => { await syncNow(p); setLast(Date.now()); setLastError(null); setMsg({ tone: "success", text: t("cloud.folderRenewed") }); })}>{t("cloud.folderRenew")}</Button>
                </Alert>
              )}
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => run(async () => {
                  const r = await syncNow(p); setLast(Date.now()); setLastError(null);
                  setMsg({ tone: "success", text: `${r.pulled ? t("cloud.syncedMerged") : t("cloud.syncedFirst")}${filesText(r.files)}${r.filesError ? ` ${t("cloud.files.failed")}` : ""}` });
                  setFiles(await getKV<boolean>(FILES_ON, false));
                })}>{busy ? t("common.syncing") : t("settings.syncNow")}</Button>
                <Button variant="subtle" disabled={busy} onClick={() => run(async () => {
                  if (await hasVault(p)) setJoin(true); else setMsg({ tone: "info", text: t("cloud.nothingToRestore", { name: p.name }) });
                })}>{t("settings.restore")}</Button>
                <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await p.disconnect(); clearLast(); })}>{t("cloud.disconnect")}</Button>
              </div>
              {(join || (foreign === p.id && p.id !== "gdrive")) && <Suspense fallback={null}><JoinVault provider={p} onDone={(joined) => { setJoin(false); setLast(Date.now()); setMsg({ tone: "success", text: t(joined ? "joinVault.joined" : "cloud.syncedMerged") }); }} /></Suspense>}
              {last > 0 && <p className="text-xs text-slate-500">{t("settings.lastSync", { date: formatDate(last, i18n.language) })}</p>}
            </>
          ) : (
            <>
              {p.id === "folder" && <p className="text-sm text-slate-600">{t("cloud.folderHint")}</p>}
              <Button disabled={busy} onClick={() => run(async () => {
                const label = await p.connect(); clearLast();
                await setActiveProvider(p.id);
                track("cloud-connect", p.id);
                setMsg({ tone: "success", text: t("cloud.connectedAs", { account: label }) });
              })}>{p.id === "folder" ? t("cloud.chooseFolder") : t("cloud.connect", { name: p.name })}</Button>
            </>
          )}
          {CONFIG_KEYS[p.id] && <AdvancedClientId k={CONFIG_KEYS[p.id]!} onSaved={() => { resetOneDrive(); void refresh(); }} />}
        </div>
      )}

      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoSync} onChange={async (e) => { setAutoSync(e.target.checked); await setKV("settings.autoSync", e.target.checked); }} />{t("cloud.autoSync")}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={syncVault} onChange={async (e) => { setSyncVault(e.target.checked); await setKV("settings.syncVault", e.target.checked); }} />{t("settings.syncVault")}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={files} onChange={async (e) => { setFiles(e.target.checked); await setKV(FILES_ON, e.target.checked); }} />{t("cloud.files.on")}</label>
        <p className="ps-6 text-xs text-slate-500">{t("cloud.files.hint")}</p>
        {st?.account && p?.id !== "folder" && <PdfsRow name={p!.name} />}
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </Card>
  );
}

/** The PDFs that were written on, as real files in the cloud: on or off, how many, how big and when. */
function PdfsRow({ name }: { name: string }) {
  const books = useLiveQuery(() => getKV<boolean>("settings.syncBooks", false), [], false);
  const { t, i18n } = useTranslation(), on = useLiveQuery(() => getKV<boolean>(PDFS_ON, false), [], false), s = useLiveQuery(() => getKV<PdfsState | null>("cloud.pdfs.state", null), [], null), [bad, setBad] = useState(false);
  const turn = async (v: boolean) => { await setKV(PDFS_ON, v); setBad(false); if (v) try { const p = await activeProvider(); if (p) await syncNow(p); } catch { setBad(true); } };
  if (books) return null; // they go with the notebooks then (notes/cloudBooks.ts)
  return <>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => void turn(e.target.checked)} />{t("cloud.pdfs.on", { name })}</label>
    <p className="ps-6 text-xs text-slate-500">{t("cloud.pdfs.hint")} <span dir="ltr">Havruta/summaries</span></p>
    {on && <p role="status" data-pdfs-state className="ps-6 text-xs text-slate-600">{bad ? t("cloud.pdfs.failed") : s ? `${t("cloud.pdfs.state", { count: s.count, size: (s.bytes / 1048576).toFixed(1) })} · ${t("settings.lastSync", { date: formatDate(s.at, i18n.language) })}${s.copies ? ` · ${t("cloud.pdfs.copies", { count: s.copies })}` : ""}${s.skipped ? ` · ${t("cloud.pdfs.skipped", { count: s.skipped })}` : ""}` : t("cloud.pdfs.wait")}</p>}
  </>;
}

/** For the site owner / self-hosters: override the app ID baked in at build time. */
function AdvancedClientId({ k, onSaved }: { k: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  useEffect(() => { getKV<string>(k, "").then(setV); }, [k]);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-xs text-slate-500">{t("cloud.advanced")}</summary>
      <div className="mt-2">
        <Field label={t("cloud.clientId")} hint={<>{t("cloud.clientIdHint")} <code dir="ltr">{location.origin + location.pathname}</code></>}>
          <Input dir="ltr" value={v} onChange={(e) => setV(e.target.value)} onBlur={async () => { await setKV(k, v.trim()); onSaved(); }} />
        </Field>
      </div>
    </details>
  );
}
