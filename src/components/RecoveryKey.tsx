import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { vault } from "../crypto/vault";
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { Alert, Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** The new key, shown once: copied, saved as a file, and gone when the student says it is kept. */
export function RecoveryCode({ code, onSaved }: { code: string; onSaved: () => void }) {
  const { t } = useTranslation(), [copied, setCopied] = useState(false);
  const download = () => {
    const text = `${t("recovery.fileTitle")}\n\n${code}\n\n${t("recovery.fileNote")}\nhttps://havruta-app.github.io/\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "havruta-recovery-key.txt" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div data-recovery-code className="animate-fade-up space-y-3 rounded-2xl border-2 border-dashed border-brand-600 bg-brand-50 p-4">
      <p className="text-sm font-semibold">{t("recovery.showOnce")}</p>
      <p dir="ltr" className="select-all text-center font-mono text-xl font-bold tracking-wider text-brand-800 sm:text-2xl">{code}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="subtle" onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); }}>{copied ? <><AppIcon n="check" /> {t("common.copied")}</> : t("common.copy")}</Button>
        <Button variant="subtle" onClick={download}><AppIcon n="download" /> {t("recovery.download")}</Button>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" onChange={(e) => e.target.checked && setTimeout(onSaved, 300)} />{t("recovery.savedIt")}</label>
    </div>
  );
}

/** Settings card: create a one-time recovery key, shown once, to reset a forgotten code. */
export function RecoveryKeyCard() {
  const { t } = useTranslation();
  // Re-read when the vault meta changes.
  const has = useLiveQuery(async () => { await db.kv.get("vault.meta"); return vault.hasRecovery(); }, []);
  const [code, setCode] = useState("");
  const [stay, setStay] = useState(vault.remembered), [failed, setFailed] = useState(false);
  const office = useLiveQuery(async () => !!(await db.syncMeta.get("officeMode"))?.value, [], false);

  async function create() {
    if (has && !confirm(t("recovery.replaceConfirm"))) return;
    setCode(await vault.createRecoveryKey());
  }

  return (
    <Card className="space-y-3">
      {!office && <label className="flex min-h-11 cursor-pointer items-start gap-3 border-b border-slate-100 pb-3 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={stay} disabled={isDemo()} onChange={async (e) => { const on = e.target.checked, ok = await vault.remember(on); setStay(on && ok); setFailed(!ok); }} />
        <span><b className="block font-semibold text-slate-900">{t("lock.remember")}</b><span className="text-slate-600">{t("lock.rememberHint")}</span></span>
      </label>}
      {failed && <Alert tone="warn">{t("lock.rememberFailed")}</Alert>}
      <h2 className="font-semibold"><AppIcon n="key" /> {t("recovery.title")}</h2>
      <p className="text-sm text-slate-600">{t("recovery.intro")}</p>
      {code ? <RecoveryCode code={code} onSaved={() => setCode("")} /> : (
        <>
          {has ? <Alert tone="success"><AppIcon n="check" /> {t("recovery.has")}</Alert> : <Alert tone="warn">{t("recovery.none")}</Alert>}
          <Button variant={has ? "subtle" : "primary"} onClick={create}>{has ? t("recovery.replace") : t("recovery.create")}</Button>
        </>
      )}
    </Card>
  );
}

/** Lock screen: open the vault with the recovery key and choose a new code. */
export function RecoverForm({ onDone, open }: { onDone: () => void; /** Another vault than the one here: the code was replaced on another device. */ open?: (key: string, pin: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="animate-fade-up space-y-3 rounded-2xl bg-slate-50 p-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pin.length < 6) return setErr(t("lock.tooShort"));
      if (pin !== pin2) return setErr(t("lock.mismatch"));
      setBusy(true);
      try { await (open ? open(key, pin) : vault.recover(key, pin)); onDone(); }
      catch (er) { setErr(/^(BAD_RECOVERY|NEEDS_OLD)$/.test((er as Error).message) ? t("recovery.bad") : (er as Error).message); }
      finally { setBusy(false); }
    }}>
      <p className="text-sm font-semibold"><AppIcon n="key" /> {t("recovery.useTitle")}</p>
      <input dir="ltr" autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" value={key} onChange={(e) => setKey(e.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono uppercase tracking-wider outline-none focus:border-brand-600" required />
      <input type="password" autoComplete="new-password" placeholder={t("recovery.newPin")} value={pin} onChange={(e) => setPin(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600" />
      <input type="password" autoComplete="new-password" placeholder={t("lock.confirm")} value={pin2} onChange={(e) => setPin2(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600" />
      {err && <Alert tone="error">{err}</Alert>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? t("common.loading") : t("recovery.useSubmit")}</Button>
    </form>
  );
}
