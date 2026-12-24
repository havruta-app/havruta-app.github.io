import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import QRCode from "qrcode";
import { db } from "../db/db";
import { vault } from "../crypto/vault";
import { accountLabel } from "../moodle/institutions";
import { connectAccount, syncAccount } from "../moodle/sync";
import { applyExtras, applyLookExtras, claimPairNonce, clearPair, collectExtras, describeBundle, makePairLink, newPairCode, notePairTry, openPairLink, type PairBundle, type PairChoice, type PairedAccount } from "../moodle/pairing";
import { isIOS, isStandalone } from "../pwa/install";
import { Alert, Button, Card, Input, errMsg } from "./ui";
import { confetti, toast } from "./fx";
import { go } from "./hooks";
import { track } from "../usageLazy";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const SHOW_SECONDS = 120;

/** Computer side: show a QR code + a separate 6-digit code that hand the connections to a phone. */
export function PairPhoneCard() {
  const { t, i18n } = useTranslation();
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const usable = accounts.filter((a) => a.status !== "expired" && !a.authMode), bySession = accounts.some((a) => a.authMode);
  const [shown, setShown] = useState<{ qr?: string; code: string; link: string; plain?: boolean } | null>(null);
  const [choice, setChoice] = useState<PairChoice>({ prefs: true, groups: false, keys: false });
  const [copied, setCopied] = useState(false);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!shown) return;
    const id = setInterval(() => setLeft((s) => { if (s <= 1) { setShown(null); return 0; } return s - 1; }), 1000);
    return () => clearInterval(id);
  }, [shown]);

  async function show() {
    setErr("");
    try {
      const list: PairedAccount[] = [];
      for (const a of usable) {
        const token = await vault.get(a.tokenRef);
        if (token) list.push({ institutionId: a.institutionId, siteUrl: a.siteUrl, token });
      }
      if (!list.length) throw new Error(t("pair.none"));
      const code = newPairCode();
      const extras = await collectExtras(choice), make = () => makePairLink(list, code, location.origin + location.pathname, Date.now(), extras);
      let link = await make(), plain = false;
      // Colors and course names go only while the QR stays easy to scan; the cloud backup carries them too.
      if (link.length > 2300 && extras.prefs?.look) {
        const { look: _look, ...prefs } = extras.prefs;
        extras.prefs = prefs;
        const small = await make();
        if (small.length <= 2300) { link = small; plain = true; }
      }
      // A dense QR is hard to scan from a screen: past ~2,300 characters offer the link as text instead.
      const qr = link.length <= 2300
        ? await QRCode.toDataURL(link, { margin: 1, width: 560, errorCorrectionLevel: "L", color: { dark: "#1e3a5f", light: "#ffffff" } }).catch(() => undefined)
        : undefined;
      setShown({ qr, code, link, plain }); setLeft(SHOW_SECONDS); setCopied(false);
    } catch (e) { setErr(errMsg(e)); }
  }


  return (
    <Card className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold"><AppIcon n="phone" /> {t("pair.title")}</h2>
        <p className="text-sm text-slate-600">{t("pair.sub")}</p>
        {bySession && <p className="mt-1 text-xs text-slate-500"><AppIcon n="puzzle" /> {t("session.phone")}</p>}
      </div>
      {!usable.length ? <p className="text-sm text-slate-500">{t("pair.none")}</p> : !shown ? (
        <>
          <p className="text-xs text-slate-500">{t("pair.willSend", { list: usable.map((a) => accountLabel(a, i18n.language)).join(", ") })}</p>
          <fieldset className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
            <legend className="px-1 text-xs font-medium text-slate-500">{t("pair.alsoSend")}</legend>
            {(["prefs", "groups", "keys"] as const).map((k) => (
              <label key={k} className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={choice[k]} onChange={(e) => setChoice({ ...choice, [k]: e.target.checked })} />
                <span>{t(`pair.opt.${k}`)}{k === "keys" && choice.keys && <span className="mt-1 block rounded-md bg-red-50 px-2 py-1 text-xs text-red-700 ring-1 ring-slate-200"><AppIcon n="alert" /> {t("pair.keysWarn")}</span>}</span>
              </label>
            ))}
          </fieldset>
          <Button type="button" onClick={show}>{t("pair.show")}</Button>
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          {shown.qr ? <img src={shown.qr} alt={t("pair.qrAlt")} className="h-56 w-56 rounded-xl ring-1 ring-slate-200" />
            : <div className="w-56 space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
                <p>{t("pair.tooBig")}</p>
                <Button type="button" variant="subtle" onClick={async () => { await navigator.clipboard.writeText(shown.link); setCopied(true); }}>{copied ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="copy" /> {t("pair.copyLink")}</>}</Button>
              </div>}
          <div className="space-y-2 text-sm">
            <ol className="list-decimal space-y-1 ps-5">
              <li>{t("pair.step1")}</li>
              <li>{t("pair.step2")}</li>
              <li>{t("pair.step3")}</li>
            </ol>
            <p className="text-xs text-slate-500">{t("pair.codeLabel")}</p>
            <p dir="ltr" className="font-mono text-3xl font-bold tracking-[0.3em] text-brand-700">{shown.code.slice(0, 3)} {shown.code.slice(3)}</p>
            {shown.plain && <p className="text-xs text-slate-600"><AppIcon n="palette" /> {t("pair.noLook")}</p>}
            <p className="text-xs text-slate-500">{t("pair.hidesIn", { s: left })}</p>
            <Button type="button" variant="subtle" onClick={() => setShown(null)}>{t("pair.hide")}</Button>
            <Button type="button" variant="ghost" onClick={show}><AppIcon n="refresh" /> {t("pair.newCode")}</Button>
          </div>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("pair.privacy")}</p>
    </Card>
  );
}

/** Phone side: the QR link was opened; ask for the code, show what is inside, import only after "yes". */
export function PairReceive({ blob, onDone }: { blob: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [bundle, setBundle] = useState<PairBundle | null>(null);
  const [msg, setMsg] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const iosSafari = isIOS() && !isStandalone();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try { setBundle(await openPairLink(blob, code)); }
    catch (e) {
      if (errMsg(e) === "EXPIRED") { clearPair(); setMsg({ tone: "error", text: t("pair.expired") }); return; }
      const tries = notePairTry();
      setMsg({ tone: "error", text: tries >= 5 ? t("pair.tooMany") : t("pair.badCode") });
      if (tries >= 5) setTimeout(onDone, 2500);
    } finally { setBusy(false); }
  }

  async function confirmImport() {
    if (!bundle) return;
    setBusy(true); setMsg(null);
    if (Date.now() > bundle.exp) { clearPair(); setBusy(false); setMsg({ tone: "error", text: t("pair.expired") }); return; }
    try { await claimPairNonce(bundle.nonce, bundle.exp); }
    catch { clearPair(); setBusy(false); setMsg({ tone: "error", text: t("pair.replayed") }); return; }
    clearPair();
    await applyExtras(bundle);
    let ok = 0, courses = 0;
    for (const a of bundle.accounts) {
      try {
        const acc = await connectAccount(a.institutionId, a.siteUrl, { token: a.token });
        ok++;
        try { courses += await syncAccount(acc); } catch (e) { console.warn("pair sync", e); }
      } catch (e) { console.warn("pair connect", e); }
    }
    try { await applyLookExtras(bundle.prefs?.look); } catch (e) { console.warn("pair look", e); }
    setBusy(false);
    if (bundle.accounts.length && !ok) { setMsg({ tone: "error", text: t("pair.failed") }); return; }
    track("pair-ok");
    confetti({ y: 0.3 });
    toast(t("pair.done", { count: ok, courses }), 3500);
    onDone(); go("");
    if (bundle.prefs?.lang && bundle.prefs.lang !== document.documentElement.lang) setTimeout(() => location.reload(), 1500);
  }

  const d = bundle && describeBundle(bundle);
  return (
    <Card className="mx-auto max-w-md space-y-4">
      <div className="text-center">
        <IconBadge n="phone" tone="sky" size={56} />
        <h1 className="text-xl font-bold">{t("pair.receiveTitle")}</h1>
        <p className="text-sm text-slate-600">{d ? t("pair.previewSub") : t("pair.receiveSub")}</p>
      </div>
      {iosSafari && !d && <Alert tone="info"><AppIcon n="book" /> {t("pair.iosNote")}</Alert>}
      {!d ? (
        <form onSubmit={submit} className="space-y-3">
          <Input dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus aria-label={t("pair.codeLabel")}
            placeholder="123 456" className="text-center font-mono text-2xl tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))} />
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" className="flex-1" disabled={busy || code.replace(/\D/g, "").length !== 6}>{busy ? t("pair.checking") : t("pair.next")}</Button>
            <Button type="button" variant="ghost" onClick={() => { clearPair(); onDone(); }}>{t("common.cancel")}</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
            <li><AppIcon n="building" /> {t("pair.pv.sites", { count: d.sites.length })} <span dir="ltr" className="text-xs text-slate-500">{d.sites.join(", ")}</span></li>
            {d.prefs > 0 && <li><AppIcon n="sliders" /> {t("pair.pv.prefs", { count: d.prefs })}{d.classes ? ` · ${t("pair.pv.classes", { count: d.classes })}` : ""}{d.look ? ` · ${t("pair.pv.look", { count: d.look })}` : ""}</li>}
            {d.groups > 0 && <li><AppIcon n="users" /> {t("pair.pv.groups", { count: d.groups })}</li>}
            {d.nostr && <li><AppIcon n="user" /> {t("pair.pv.nostr")}</li>}
            {d.keys.length > 0 && <li className="text-red-700"><AppIcon n="key" /> {t("pair.pv.keys", { list: d.keys.join(", ") })}</li>}
          </ul>
          <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("pair.pv.vault")}</p>
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <div className="flex gap-2">
            <Button type="button" className="flex-1" onClick={confirmImport} disabled={busy}>{busy ? t("pair.connecting") : t("pair.importNow")}</Button>
            <Button type="button" variant="ghost" onClick={() => { clearPair(); onDone(); }}>{t("common.cancel")}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
