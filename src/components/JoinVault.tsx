/**
 * The keys and grades in the cloud were made with another device's code. Entering that code joins the two; until then
 * they are left untouched. Giving them up is possible too, but only on purpose.
 */
import { lazy, Suspense, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { adoptVault, syncNow, type CloudProvider } from "../cloud";
import { cloudErrorKind } from "../cloud/errors";
import { db } from "../db/db";
import { Alert, Button, Field, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const DeviceSetup = lazy(() => import("../sync/DeviceSetup"));

export default function JoinVault({ provider, onDone }: { provider: CloudProvider; onDone: (joined: boolean) => void }) {
  const { t } = useTranslation();
  const fresh = !!useLiveQuery(async () => !!(await db.syncMeta.get("newCode")) && (await import("../sync/join")).newCodeWaits(), []);
  const [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function run(f: () => Promise<boolean>) {
    setBusy(true); setErr("");
    try { onDone(await f()); }
    catch (e) { setErr((e as Error).message === "BAD_PIN" ? t(fresh ? "lock.badNew" : "joinVault.bad") : t(`cloud.err.${cloudErrorKind(e)}`)); }
    finally { setBusy(false); setPin(""); }
  }
  const join = () => { if (pin && !busy) void run(async () => { if (!(await adoptVault(provider, pin))) throw new Error("NOT_FOUND"); return true; }); };
  return (
    <section data-join-vault aria-labelledby="join-vault" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <div>
        <h3 id="join-vault" className="font-semibold text-slate-900"><AppIcon n="key" /> {t(fresh ? "lock.newTitle" : "joinVault.title")}</h3>
        <p className="text-slate-700">{t(fresh ? "lock.newBody" : "joinVault.body")}</p>
      </div>
      {/* Not a form: this card can sit inside one. */}
      <Field label={t(fresh ? "lock.newPin" : "joinVault.code")} hint={t("joinVault.hint")}>
        <Input type="password" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); join(); } }} />
      </Field>
      {provider.id !== "folder" && <Suspense fallback={null}><DeviceSetup /></Suspense>}
      {err && <Alert tone="error">{err}</Alert>}
      <Button type="button" className="w-full" disabled={busy || !pin} onClick={join}>{t(busy ? "common.syncing" : "joinVault.go")}</Button>
      <details>
        <summary className="flex min-h-10 cursor-pointer items-center text-slate-600">{t("joinVault.forgot")}</summary>
        <p className="mb-2 text-slate-700">{t("joinVault.replaceBody")}</p>
        <Button type="button" variant="subtle" disabled={busy} onClick={() => { if (confirm(t("joinVault.replaceConfirm"))) void run(async () => { await syncNow(provider, { replace: true }); return false; }); }}>{t("joinVault.replace")}</Button>
      </details>
    </section>
  );
}
