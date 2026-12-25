/** Everything on screen that belongs to session mode (a Moodle read through the browser extension). Loaded only when there is one. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Account } from "../db/db";
import { accountLabel } from "../moodle/institutions";
import { connectSession, syncAccount } from "../moodle/sync";
import { detectExtension, ExtensionTokenError } from "../moodle/extension";
import { extensionSupportsSession, loginSession, onSessionEvent, SESSION_VERSION, sessionStatus, setKeepAlive, type SessionStatus } from "../moodle/extensionBridge";
import { Alert, Button, Card } from "./ui";
import { ExtensionGuide } from "./ExtensionGuide";
import { AppIcon } from "./ui/AppIcons";
import { syncErrorText } from "./syncErrors";
import { toast } from "./fx";

/** undefined: still asking. null: no extension here (a phone, another browser), or one that is too old. */
function useStatus(account: Account) {
  const [st, setSt] = useState<SessionStatus | null | undefined>(undefined);
  const read = useCallback(() => void sessionStatus(account.siteUrl).then(setSt), [account.siteUrl]);
  useEffect(() => {
    read();
    const seen = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [read, account.status, account.lastSyncOk]);
  return [st, read] as const;
}

/** Quiet when all is well, one click when a login is needed. What was already read always stays on screen. */
export function SessionPill({ account, name = false }: { account: Account; name?: boolean }) {
  const { t, i18n } = useTranslation();
  const [st, read] = useStatus(account);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [err, setErr] = useState("");
  const [closed, setClosed] = useState(0);
  useEffect(() => { void getKV<Record<string, number>>(`session.closed.${account.id}`, {}).then((c) => setClosed(Object.keys(c).length)); }, [account.id, account.lastSyncOk]);
  useEffect(() => onSessionEvent((e) => { if (e.siteUrl === account.siteUrl) { setWaiting(e.state === "login"); read(); } }), [account.siteUrl, read]);

  async function reconnect() {
    setBusy(true); setErr("");
    try { await syncAccount(await connectSession(account.institutionId, await loginSession(account.siteUrl))); toast(t("session.back")); }
    catch (e) { if (!(e instanceof ExtensionTokenError && e.code === "CANCELLED")) setErr(e instanceof ExtensionTokenError ? t("connect.extError", { code: e.code }) : syncErrorText(e, t)); }
    finally { setBusy(false); read(); }
  }

  if (st === undefined) return null;
  const site = accountLabel(account, i18n.language), prefix = name ? `${site}: ` : "";
  const mins = account.lastSyncOk ? Math.round((Date.now() - account.lastSyncOk) / 60_000) : -1;
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" });
  const when = mins < 0 ? "" : mins < 60 ? rtf.format(-mins, "minute") : mins < 2880 ? rtf.format(-Math.round(mins / 60), "hour") : rtf.format(-Math.round(mins / 1440), "day");
  const needs = !!st && (!st.connected || st.state === "needs_reauth" || account.status === "expired");
  return (
    <div data-session={st === null ? "away" : needs ? "login" : "ok"} className="space-y-2">
      {waiting && <Alert tone="info"><AppIcon n="lock" /> {t("session.finishLogin")}</Alert>}
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-1.5 text-xs ${needs ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200" : "bg-slate-100 text-slate-600"}`}>
        <span className="min-w-0 [overflow-wrap:anywhere]"><AppIcon n={needs ? "key" : "puzzle"} /> {prefix}{st === null ? t("session.away") : needs ? t("session.needsLogin") : when ? t("session.ok", { when }) : t("session.okNew")}</span>
        {closed > 0 && !needs && <span data-closed-courses className="min-w-0 [overflow-wrap:anywhere]">{t("session.closed", { count: closed })}</span>}
        {needs && <button type="button" onClick={() => void reconnect()} disabled={busy} className="min-h-8 rounded-lg px-2 font-semibold underline underline-offset-2 disabled:opacity-60">{busy ? t("common.loading") : t("session.reconnect")}</button>}
      </div>
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  );
}

/** Settings: stay connected in the background, per Moodle read this way. */
export function SessionSettings() {
  const { t } = useTranslation();
  const list = useLiveQuery(() => db.accounts.filter((a) => a.authMode === "extension-session").toArray(), []);
  if (!list?.length) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="puzzle" /> {t("session.settingsTitle")}</h2>
      <p className="text-xs text-slate-500">{t("session.settingsBody")}</p>
      {list.map((a) => <KeepAlive key={a.id} account={a} />)}
      <p className="text-xs text-slate-500"><AppIcon n="phone" /> {t("session.phone")}</p>
    </Card>
  );
}
function KeepAlive({ account }: { account: Account }) {
  const { t, i18n } = useTranslation();
  const [st, read] = useStatus(account);
  return (
    <label className="flex min-h-9 items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1 h-4 w-4" disabled={!st?.connected} checked={!!st?.connected && st.keepAlive !== false}
        onChange={(e) => void setKeepAlive(account.siteUrl, e.target.checked).then(read)} />
      <span>{t("session.keepAlive", { site: accountLabel(account, i18n.language) })}{st === null && <span className="block text-xs text-slate-500">{t("session.away")}</span>}</span>
    </label>
  );
}

/** Connect screen, for a Moodle that gives apps no key: through the extension, or go on without Moodle. */
export function SessionConnect({ siteUrl, show, tried, busy, onLogin, onStandalone, onExtension }: { siteUrl: string; /** It appears after a failed try: bring it into view. */ show?: boolean; /** The site did not refuse; the try just did not finish. */ tried?: boolean; busy: boolean; onLogin: () => void; onStandalone: () => void; onExtension: () => void }) {
  const { t } = useTranslation();
  const [ext, setExt] = useState<"no" | "old" | "yes" | "">("");
  const look = useCallback(() => void detectExtension().then((has) => setExt(!has ? "no" : extensionSupportsSession() ? "yes" : "old")), []);
  useEffect(look, [look]);
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (show && ext) box.current?.scrollIntoView({ block: "center" }); }, [show, ext]);
  const found = useCallback(() => { look(); onExtension(); }, [look, onExtension]);
  let host = siteUrl;
  try { host = new URL(siteUrl).host; } catch { /* still being typed */ }
  return (
    <section ref={box} role={show ? "status" : undefined} aria-labelledby="session-login" data-session-connect={ext} className="space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm">
      <h2 id="session-login" className="font-semibold"><AppIcon n="puzzle" /> {t("session.connectTitle")}</h2>
      <p className="text-slate-700 [overflow-wrap:anywhere]">{t(tried ? "session.connectTried" : ext === "yes" ? "session.connectBody" : "session.connectNoExt", { site: host })}</p>
      {ext === "yes" ? <Button type="button" className="w-full" onClick={onLogin} disabled={busy}><AppIcon n="cap" /> {t("session.connect")}</Button> : ext && (
        <ExtensionGuide needs={SESSION_VERSION} onDetected={found} />
      )}
      <Button type="button" variant="subtle" className="w-full" onClick={onStandalone}><AppIcon n="notebook" /> {t("session.standalone")}</Button>
      <p className="text-xs text-slate-600">{t("session.limits")}</p>
    </section>
  );
}
