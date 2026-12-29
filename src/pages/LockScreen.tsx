import { tourOnFirstEntry } from "../tour/state";
import "../components/halo.css";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { vault } from "../crypto/vault";
import { Alert, Button, Field, Input, errMsg } from "../components/ui";
import type { CloudProvider } from "../cloud";
import { getKV, setKV } from "../db/db";
import { AnimatedLogo, codeStrength, confetti, toast } from "../components/fx";
const RecoverForm = lazy(() => import("../components/RecoveryKey").then((m) => ({ default: m.RecoverForm })));
import { ensurePersistentStorage } from "../pwa/install";
import { AppIcon } from "../components/ui/AppIcons";
import { onPhone, stayOnPhone, staysOnPhone } from "../lib/phone";
import { pendingPair } from "../moodle/pairLink";
import { enterDemo } from "../demo/mode";
const Bridge = lazy(() => import("../components/Bridge"));

/** Its own chunk: only new visitors download it. */
const loadLanding = () => import("../landing/Landing");
export const Landing = lazy(loadLanding);

const STRENGTH_COLORS = ["bg-slate-200", "bg-red-400", "bg-amber-400", "bg-emerald-400", "bg-emerald-500"];

const providerLabel = (p: CloudProvider, t: (k: string) => string) => p.id === "folder" ? t("cloud.folderName") : p.name;

export function LockScreen() {
  const { t } = useTranslation();
  const [exists, setExists] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(vault.wantsRemember);
  const [restorable, setRestorable] = useState<CloudProvider[]>([]);
  const [showRestore, setShowRestore] = useState(false);
  const [started, setStarted] = useState(() => !!pendingPair()); // came with a code from the computer: nothing to explain
  const [bridge, setBridge] = useState(false); // on a phone, before connecting Moodle: "easier on a computer"
  const way = useRef<string>(undefined); // "moodle": straight to connecting once the code is chosen
  const [name, setName] = useState("");
  const [forgot, setForgot] = useState(false);
  const [hasRecovery, setHasRecovery] = useState(false);
  useEffect(() => { void vault.hasRecovery().then(setHasRecovery); }, [exists]);

  // The cloud code loads after the first paint; it is ready long before anyone taps "restore".
  const cloud = useRef<typeof import("../cloud") | null>(null);
  useEffect(() => {
    vault.exists().then(setExists);
    void import("../cloud").then((m) => {
      cloud.current = m;
      return Promise.all(m.PROVIDERS.map(async (p) => ((await p.available()) ? p : null)));
    }).then((l) => setRestorable(l.filter((p): p is CloudProvider => !!p))).catch(() => {});
  }, []);

  const fail = (text: string) => { setErr(text); setShake((n) => n + 1); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (pin.length < 6) return fail(t("lock.tooShort"));
    if (!exists && pin !== pin2) return fail(t("lock.mismatch"));
    setBusy(true);
    void ensurePersistentStorage(); // during the click, so browsers that need a gesture grant it
    try {
      if (exists) {
        await vault.unlock(pin);
        void cloud.current?.finishRestore(); // a backup just restored: its courses follow
        const who = await getKV<string>("settings.displayName", "");
        toast(who ? t("lock.helloName", { name: who }) : t("lock.hello"));
      } else {
        if (name.trim()) await setKV("settings.displayName", name.trim().slice(0, 60));
        const next = way.current === "moodle" && !location.hash.replace(/^#\/?/, "") ? "#/connect" : "";
        tourOnFirstEntry(); // the tour waits on the home screen: connecting comes first
        if (next) location.hash = next;
        await vault.create(pin);
        confetti();
        toast(name.trim() ? t("lock.welcomeName", { name: name.trim() }) : t("lock.welcome"), 3200);
      }
      if (!(await vault.remember(remember))) toast(t("lock.rememberFailed"), 5000);
    } catch (e) {
      fail(errMsg(e) === "BAD_PIN" ? t("lock.bad") : errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const google = restorable.find((p) => p.id === "gdrive");
  async function restore(p: CloudProvider) {
    setErr("");
    try {
      if (!(await p.connected())) await p.connect();
      const m = cloud.current!;
      await m.setActiveProvider(p.id);
      if (await m.restoreVault(p)) { setBridge(false); setStarted(true); setExists(true); toast(t("lock.restored"), 5000); }
      else { await m.wrongAccount(p); fail(t("cloud.nothingToRestore", { name: providerLabel(p, t) })); }
    } catch (e) {
      const { cloudErrorKind } = await import("../cloud/errors");
      fail(t(`cloud.err.${cloudErrorKind(e)}`));
    }
  }

  if (exists === null) return null;
  if (!exists && !started) return <Suspense fallback={<div className="min-h-dvh" />}><Landing onStart={(w) => { way.current = w; if (w === "moodle" && onPhone() && !staysOnPhone()) setBridge(true); setStarted(true); scrollTo(0, 0); }} /></Suspense>;
  if (!exists && bridge) return (
    <div className="mx-auto max-w-md pt-2">
      <button type="button" onClick={() => { setBridge(false); setStarted(false); }} className="mb-2 min-h-11 text-sm text-slate-600 hover:underline">{t("lock.backToAbout")}</button>
      <div className="card animate-fade-up rounded-2xl bg-white p-5 shadow-sm">
        <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-slate-100" />}>
          <Bridge onHere={() => { stayOnPhone(); setBridge(false); scrollTo(0, 0); }} onDemo={enterDemo} onRestore={google && (() => restore(google))} />
        </Suspense>
        {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
      </div>
    </div>
  );

  const strength = codeStrength(pin);
  const match = !exists && pin2.length > 0 && pin2 === pin;
  const mismatch = !exists && pin2.length >= pin.length && pin2.length > 0 && pin2 !== pin;
  const pinType = show ? "text" : "password";

  return (
    <div className="relative isolate mx-auto max-w-md pt-6">
      <div className="halo mb-6 py-4 text-center">
        <div className="mx-auto mb-3 w-fit animate-pop"><AnimatedLogo size={64} className="animate-float rounded-2xl shadow-xl" /></div>
        <h1 className="animate-fade-up text-3xl font-extrabold text-slate-900">{exists ? t("lock.welcomeBack") : t("app.name")}</h1>
        <p className="animate-fade-up text-slate-600 [animation-delay:120ms]">{exists ? t("lock.welcomeBackSub") : t("app.tagline")}</p>
      </div>
      <div key={shake} className={`rounded-2xl bg-white/95 p-6 shadow-xl ring-1 ring-slate-200 backdrop-blur-sm ${shake ? "animate-shake" : "animate-pop [animation-delay:150ms]"}`}>
        <form onSubmit={submit} className="space-y-4">
          <h2 className="text-lg font-semibold">{exists ? t("lock.unlockTitle") : t("lock.createTitle")}</h2>
          {!exists && <p className="text-sm text-slate-600">{t("lock.createBody")}</p>}
          <Field label={t("lock.pin")}>
            <div className="relative">
              <Input type={pinType} autoComplete={exists ? "current-password" : "new-password"} value={pin} onChange={(e) => { setPin(e.target.value); setErr(""); }} autoFocus className="pe-11" />
              <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 end-0 flex w-10 items-center justify-center text-slate-400 transition hover:text-brand-700" aria-label={show ? t("lock.hide") : t("lock.show")} aria-pressed={show}>
                {show ? <AppIcon n="eyeOff" /> : <AppIcon n="eye" />}
              </button>
            </div>
          </Field>
          {!exists && pin.length > 0 && (
            <div className="-mt-2 animate-fade-up" aria-live="polite">
              <div className="flex gap-1">
                {[1, 2, 3, 4].map((i) => <div key={i} className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${strength >= i ? STRENGTH_COLORS[strength] : "bg-slate-200"}`} />)}
              </div>
              <p className="mt-1 text-xs text-slate-600">{t(strength ? `lock.strength.${strength}` : "lock.tooShort")}</p>
            </div>
          )}
          {!exists && (
            <Field label={t("lock.confirm")}>
              <div className="relative">
                <Input type={pinType} autoComplete="new-password" value={pin2} onChange={(e) => { setPin2(e.target.value); setErr(""); }} className={`pe-11 transition ${match ? "!border-emerald-400 !ring-slate-200" : mismatch ? "!border-red-300" : ""}`} />
                {match && (
                  <svg className="absolute end-3 top-1/2 h-5 w-5 -translate-y-1/2 animate-pop text-emerald-700" viewBox="0 0 24 24" fill="none" aria-label={t("lock.matches")}>
                    <circle cx="12" cy="12" r="11" fill="currentColor" opacity=".15" />
                    <path className="check-draw" d="M6.5 12.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
            </Field>
          )}
          {!exists && <Field label={t("lock.displayName")} hint={t("lock.displayNameHint")}><Input autoComplete="nickname" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>}
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span><b className="block font-medium text-slate-800">{t("lock.remember")}</b><span className="text-xs text-slate-600">{t("lock.rememberHint")}</span></span>
          </label>
          {err && <Alert tone="error">{err}</Alert>}
          <Button type="submit" disabled={busy} className="shine w-full !py-3 text-base transition active:scale-[0.98]">
            {busy ? <span className="inline-flex items-center gap-2"><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />{t("common.loading")}</span> : exists ? t("lock.unlock") : t("lock.create")}
          </Button>
          {!exists && restorable.length > 0 && (!showRestore
            ? <Button type="button" variant="subtle" className="w-full" onClick={() => setShowRestore(true)}><AppIcon n="cloud" /> {t("lock.restore")}</Button>
            : <div className="grid grid-cols-1 animate-fade-up gap-2 sm:grid-cols-2">{restorable.map((p) => <Button key={p.id} type="button" variant="subtle" onClick={() => restore(p)}>{providerLabel(p, t)}</Button>)}</div>)}
          {exists && !forgot && (
            <button type="button" className="w-full text-center text-xs text-slate-500 hover:underline" onClick={() => setForgot(true)}>{t("lock.forgot")}</button>
          )}
          {!exists && <button type="button" onClick={() => setStarted(false)} className="w-full text-center text-xs text-slate-500 hover:underline">{t("lock.backToAbout")}</button>}
        </form>
        {/* Outside the sign-in form: a form inside a form would submit the outer one. */}
        {exists && forgot && (
            <div className="space-y-2">
              {hasRecovery && <Suspense fallback={null}><RecoverForm onDone={() => { toast(t("recovery.recovered")); }} /></Suspense>}
              {!hasRecovery && <p className="text-xs text-slate-500">{t("recovery.noneOnLock")}</p>}
              <button type="button" className="w-full text-center text-xs text-red-600 hover:underline"
                onClick={async () => { if (confirm(t("lock.wipeConfirm"))) { await vault.wipe(); await cloud.current?.forgetRestore(); setExists(false); } }}>
                {t("lock.wipe")}
              </button>
            </div>
          )}
      </div>
    </div>
  );
}
