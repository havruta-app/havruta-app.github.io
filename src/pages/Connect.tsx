import { addressIssueUrl } from "../moodle/address";
import { createPortal } from "react-dom";
import { vault } from "../crypto/vault";
import { useFocusTrap } from "../components/useFocusTrap";
import { ExtensionGuide } from "../components/ExtensionGuide";
import { browserFamily, LOGIN_FIRST_FIXED, RELOGIN_VERSION, storeFor, storeHas, storeVersion } from "../moodle/extensionLinks";
import { storePairLink } from "../moodle/pairLink";
import { LinkGuide } from "../components/LinkGuide";
import { AddressCheck } from "../components/AddressCheck";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StuckHelp } from "../components/StuckHelp";
import { INSTITUTIONS, institutionAt, moodleRoot, pickedOnMap, resolveBaseUrl, siteKey, accountLabel } from "../moodle/institutions";
import { connectAccount, connectSession, syncAccount } from "../moodle/sync";
import { probe, type Capabilities } from "../moodle/capabilities";
import { MoodleError } from "../moodle/client";
import { detectExtension, hasExtension, extensionOutdated, extensionVersion, ExtensionTokenError, requestTokenViaExtension } from "../moodle/extension";
import { clearLinkLogin, describePaste, looksLikeAppLink, pasteSummary, pendingLinkLogin, readAppLink, startLinkLogin } from "../moodle/linkLogin";
import { Alert, Button, Card, Field, Input, Select, errMsg } from "../components/ui";
import { Tabs } from "../components/Tabs";
import { go } from "../components/hooks";
import { confetti, toast } from "../components/fx";
import { hasReconnect, takeReconnect } from "../components/syncErrors";
import { track } from "../usageLazy";
import { isDemo } from "../demo/mode";
import { onPhone, stayOnPhone, staysOnPhone } from "../lib/phone";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { gdrive } from "../cloud/gdrive";
import type { SessionLogin } from "../moodle/extensionBridge";
import { AppIcon } from "../components/ui/AppIcons";

const ToComputer = lazy(() => import("../components/ToComputer"));
const Bridge = lazy(() => import("../components/Bridge"));
const AfterConnect = lazy(() => import("../components/AfterConnect"));
const JoinVault = lazy(() => import("../components/JoinVault"));
const SessionConnect = lazy(() => import("../components/SessionMode").then((m) => ({ default: m.SessionConnect })));

/** Someone who came from an institution's own page (/bgu, /tau…) starts with it chosen. */
const cameFrom = () => { try { return sessionStorage.getItem("havruta.from"); } catch { return null; } };

const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center" });

export function Connect() {
  const [FIRST] = useState(() => INSTITUTIONS.find((i) => i.id === pickedOnMap()) ?? INSTITUTIONS.find((i) => i.id === `il-${cameFrom()}`) ?? INSTITUTIONS[0]);
  const byAddress = pickedOnMap() === "custom";
  // Nothing says where they study: ask first, instead of showing the steps of some other university.
  const [picked, setPicked] = useState(() => byAddress || FIRST.id === pickedOnMap() || FIRST.id === `il-${cameFrom()}` || hasReconnect() || !!pendingLinkLogin());
  const { t, i18n } = useTranslation();
  const [send, setSend] = useState(false);
  const lang = i18n.language as "he" | "en";
  const [instId, setInstId] = useState(byAddress ? "custom" : FIRST.id);
  const [siteUrl, setSiteUrl] = useState(byAddress ? "https://" : resolveBaseUrl(FIRST) || "https://");
  // The address decides whose site it is: one changed to another college's is never kept under the picked name.
  const inst = institutionAt(instId, siteUrl);
  // On a phone, once: go on here, or use a computer (or a code or backup from it).
  const [bridge, setBridge] = useState(() => onPhone() && !staysOnPhone() && !hasReconnect());
  const [join, setJoin] = useState(false); // a backup was found: its code is asked for here
  const google = useLiveQuery(() => gdrive.available(), [], false);
  const [editUrl, setEditUrl] = useState(false);
  const [done, setDone] = useState<number | null>(null); // connected: how many courses, shown with "bring it to the phone"
  const [method, setMethod] = useState<"password" | "token">("token");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  // Shown full-screen while connecting, so a first-time user sees it is working, step by step.
  const [stage, setStage] = useState<Stage | null>(null);
  const [msg, setMsg] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [hasExt, setHasExt] = useState(false);
  const family = browserFamily(), store = storeFor(family);
  const onExtFound = useCallback(() => setHasExt(true), []);
  // Never a university password in Havruta: people sign in on the institution's own page. The one exception is a Moodle
  // that is not on the list, on a phone, where there is no extension.
  const canPassword = !inst && onPhone(), usePassword = canPassword && method === "password";
  const relogin = !!inst?.launchNeedsRelogin;
  // There an older extension ends on Moodle's error page. Until the student (or the store) has one that renews the
  // login by itself, the copied link comes first and the extension is not offered.
  const linkFirst = relogin && !(hasExt ? !extensionOutdated(extensionVersion(), RELOGIN_VERSION) : storeHas(RELOGIN_VERSION));
  // Copy-the-link login: started here, finished when the student pastes Moodle's app link.
  const [linkStarted, setLinkStarted] = useState(() => !!pendingLinkLogin());
  // What went wrong with the pasted link, shown right under the paste field (never silently ignored).
  const [linkMsg, setLinkMsg] = useState("");
  const [appLink, setAppLink] = useState("");
  useEffect(() => { detectExtension().then(setHasExt); }, []);
  // How this Moodle lets apps in, asked without logging in. A site that gives them no key goes through the extension's session mode.
  const [caps, setCaps] = useState<{ site: string; c: Capabilities } | null>(null);
  const [refused, setRefused] = useState(""); // the site whose app page showed an error just now
  const [failed, setFailed] = useState(""); // the site where the extension just stopped for any other reason: the tab was closed, no answer…
  // Extension 0.12.0 gives up where Moodle shows its error to someone who is not logged in (Haifa): log in there first, then it goes on by itself.
  const [signIn, setSignIn] = useState<"" | "ask" | "opened" | "done">("");
  const site = siteUrl.trim().replace(/\/+$/, ""), noAddress = !/^https?:\/\/[^/]+/.test(site);
  useEffect(() => {
    let live = true;
    if (!/^(https:\/\/[^/.]+\.[^/]+|http:\/\/localhost\b)/.test(site) || isDemo()) return;
    if (inst?.verified && site === resolveBaseUrl(inst)) return; // checked by us: nothing to ask before the student does
    const id = setTimeout(() => void probe(site).then((c) => { if (live) setCaps({ site, c }); }), 500);
    return () => { live = false; clearTimeout(id); };
  }, [site, inst]);
  const noKey = (!!inst?.sessionOnly && site === resolveBaseUrl(inst)) || (caps?.site === site && caps.c.recommendedMode === "extension_session"), blocked = refused === site, tried = !noKey && !blocked && failed === site;
  const [typing, setTyping] = useState(false); // no verdict on half an address, and after it not under the click that left the field: the note would move the button away
  const silent = !typing && caps?.site === site && !caps.c.known;
  // Reconnecting an account whose token expired: same institution and address, nothing to choose.
  useEffect(() => {
    const r = takeReconnect();
    if (!r) return;
    const known = INSTITUTIONS.find((i) => i.id === r.institutionId);
    if (known) choose(known.id); else setInstId("custom");
    setSiteUrl(r.siteUrl);
    setMsg({ tone: "info", text: t("sync.reconnecting", { site: accountLabel(r, i18n.language) }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byCountry = useMemo(() => {
    const m = new Map<string, typeof INSTITUTIONS>();
    for (const i of INSTITUTIONS) m.set(i.country, [...(m.get(i.country) ?? []), i]);
    // Checked addresses first; the guesses after them, marked.
    return [...m.entries()].map(([c, l]) => [c, [...l.filter((i) => i.verified), ...l.filter((i) => !i.verified)]] as const);
  }, []);

  /** Counts the steps before the connection itself, so it shows where people stop: each step once per visit, by fixed names only. */
  const counted = useRef(new Set<string>());
  function step(a: "connect-pick" | "connect-install" | "connect-login" | "connect-stuck", detail: string) {
    if (counted.current.has(a + detail)) return;
    counted.current.add(a + detail);
    track(a, detail);
  }
  const instName = inst?.id ?? "custom";
  /** Why it stopped, as a short fixed code; anything else (it could hold an address) is just "other". */
  const stuck = (code: string) => step("connect-stuck", `${instName}-${/^[A-Za-z_]{2,20}$/.test(code) ? code.toLowerCase().replace(/_/g, "-") : "other"}`);
  useEffect(() => { if (cameFrom() && FIRST.id === `il-${cameFrom()}`) step("connect-pick", FIRST.id); }, [FIRST]); // eslint-disable-line react-hooks/exhaustive-deps
  const onInstall = () => { step("connect-install", instName); track("onboarding", "desktop-extension-click"); };

  function choose(id: string) {
    setInstId(id); setSignIn(""); setPicked(true);
    const i = INSTITUTIONS.find((x) => x.id === id);
    setSiteUrl((i && resolveBaseUrl(i)) || "https://");
    setMethod("token");
  }

  /** The backup from the computer. This device already has a code of its own, so the two are joined, never swapped. */
  async function restore() {
    setMsg(null);
    try {
      const { setActiveProvider, wrongAccount, hasVault } = await import("../cloud");
      await gdrive.connect(); // always from the account picker
      if (await hasVault(gdrive)) { await setActiveProvider(gdrive.id); setJoin(true); }
      else { await wrongAccount(gdrive); setMsg({ tone: "info", text: t("cloud.nothingToRestore", { name: gdrive.name }) }); }
    } catch (e) {
      const { cloudErrorKind } = await import("../cloud/errors");
      setMsg({ tone: "error", text: t(`cloud.err.${cloudErrorKind(e)}`) });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!usePassword && looksLikeAppLink(token)) return finishLink(token);
    await connect(usePassword ? { username, password } : { token });
  }

  function openMoodleForLink(direct = false) {
    window.open(startLinkLogin(siteUrl, direct ? undefined : inst?.ssoWantsUrl), "_blank", "noopener");
    step("connect-login", `${instName}-link`);
    setLinkStarted(true);
    setMsg(null);
  }

  /** Any paste gets an answer: either it connects, or it says what was pasted instead of the app link. */
  function onLinkInput(text: string) {
    setAppLink(text);
    const kind = describePaste(text);
    if (kind === "app") { void finishLink(text); return; }
    if (kind !== "empty") stuck(`paste_${kind}`);
    setLinkMsg(kind === "empty" ? "" : `${t(`connect.link.wrong.${kind}`)} (${pasteSummary(text)})`);
  }

  async function finishLink(text: string) {
    if (!text.trim()) return;
    setLinkMsg("");
    try {
      const { siteUrl: site, token: tok } = readAppLink(text);
      clearLinkLogin();
      setAppLink("");
      await connect({ token: tok }, site);
    } catch (e) {
      const code = errMsg(e);
      stuck(code);
      setLinkMsg(t(`connect.link.err.${code}`, { defaultValue: t("connect.link.err.BAD_LINK") }));
    }
  }

  async function pasteLink() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { setLinkMsg(t("connect.link.wrong.empty")); return; }
      onLinkInput(text);
    } catch {
      setMsg({ tone: "info", text: t("connect.link.pasteManually") });
    }
  }

  async function viaExtension() {
    step("connect-login", `${instName}-ext`);
    setBusy(true);
    setMsg({ tone: "info", text: t("connect.autoWaiting") });
    try {
      const res = await requestTokenViaExtension(siteUrl.trim().replace(/\/+$/, ""), inst?.ssoWantsUrl);
      setToken(res.token);
      if (!res.verified) setMsg({ tone: "info", text: t("connect.extUnverified") });
      await connect({ token: res.token });
    } catch (e) {
      setBusy(false);
      const code = e instanceof ExtensionTokenError ? e.code : errMsg(e);
      stuck(code);
      if (code === "LAUNCH_BLOCKED") {
        setMsg(null);
        if (!signIn && inst?.ssoWantsUrl && relogin && site === resolveBaseUrl(inst) && extensionOutdated(extensionVersion(), LOGIN_FIRST_FIXED)) setSignIn("ask");
        else setRefused(site);
        return;
      }
      setFailed(site); // the other way in is offered at once, not only after a second try
      setMsg(code === "CANCELLED" ? null : { tone: "error", text: t("connect.extError", { code }) });
    }
  }

  const goOn = useRef(viaExtension);
  goOn.current = viaExtension;
  useEffect(() => {
    if (signIn !== "opened") return;
    const back = () => { if (document.hidden) return; setSignIn("done"); void goOn.current(); };
    // Leaving for Moodle's tab hides this page; coming back is what counts.
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [signIn]);

  /** The site gives apps no key: read it with the browser's own login, through the extension. */
  async function viaSession() {
    step("connect-login", `${instName}-session`);
    setBusy(true);
    setMsg({ tone: "info", text: t("connect.autoWaiting") });
    try {
      const { loginSession } = await import("../moodle/extensionBridge");
      const login = await loginSession(site);
      await connect(login, login.siteUrl);
    } catch (e) {
      setBusy(false);
      const code = e instanceof ExtensionTokenError ? e.code : errMsg(e);
      stuck(code);
      setMsg({ tone: "error", text: code === "CANCELLED" ? t("connect.extCancelled") : t("connect.extError", { code }) });
    }
  }

  async function connect(cred: { token: string } | { username: string; password: string } | SessionLogin, site = siteUrl) {
    setBusy(true); setMsg(null); setStage("checking");
    const url = site.trim().replace(/\/+$/, "");
    // By the address being connected: a pasted link may belong to another site than the one on the screen.
    const found = institutionAt(inst?.id ?? "custom", url), name = found?.id ?? "custom";
    track("connect-start", name);
    try {
      // A site already added by its address keeps that identity, so its courses and groups stay the same ones.
      const own = await db.accounts.filter((a) => a.institutionId.startsWith("custom-") && siteKey(a.siteUrl) === siteKey(url)).first();
      const id = own?.institutionId ?? found?.id ?? `custom-${new URL(url).hostname}`;
      const acc = await ("user" in cred ? connectSession(id, cred) : connectAccount(id, url, cred));
      setPassword("");
      setMsg({ tone: "success", text: t("connect.success", { name: acc.fullname }) });
      setStage("courses");
      // Through the browser's login: on to the app once courses and deadlines are in; the rest arrives behind the scenes.
      const n = await new Promise<number>((done, fail) => { syncAccount(acc, (s) => { if ((STAGES as readonly string[]).includes(s)) setStage(s as Stage); }, done).then(done, fail); });
      track("connect-ok", name);
      confetti({ y: 0.3 });
      const here = location.hash.startsWith("#/connect"), offer = here && !onPhone() && (await offerGoogle());
      if (acc.authMode) toast(`${t("connect.found", { count: n })} ${t("session.more")}`, 6000);
      else if (!offer) toast(t("connect.found", { count: n }), 3200); // the next screen says it by itself
      if (offer) setDone(n);
      else if (here) go(""); // not if they already went on to a course while it finished
    } catch (e) {
      track("connect-fail", name);
      setMsg(isDemo() ? { tone: "info", text: t("connect.demo") } : { tone: "error", text: e instanceof MoodleError && e.code === "cors" ? t("connect.cors") : errMsg(e) });
    } finally {
      setBusy(false); setStage(null);
    }
  }

  const linkLogin = !noKey && <section aria-labelledby="link-login" className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div>
            <h2 id="link-login" className="font-semibold"><AppIcon n="phone" /> {t("connect.link.title")}</h2>
            <p className="text-xs text-slate-600">{t("connect.link.sub")}</p>
          </div>
          <ol className="space-y-3 text-sm">
            <li className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">1</span>
              <div className="min-w-0 flex-1 space-y-1">
                <p>{inst?.ssoWantsUrl ? t("connect.link.step1sso") : relogin ? t("connect.link.step1relogin") : t("connect.link.step1")}</p>
                <Button type="button" variant={linkStarted ? "subtle" : "primary"} onClick={() => openMoodleForLink()} disabled={busy || noAddress}><AppIcon n="lock" /> {linkStarted ? t("connect.link.openAgain") : t("connect.link.open")}</Button>
                {inst?.ssoWantsUrl && <button type="button" onClick={() => openMoodleForLink(true)} className="ms-3 text-xs text-slate-500 underline">{t("connect.link.openDirect")}</button>}
              </div>
            </li>
            <li className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">2</span>
              <div className="min-w-0 flex-1 space-y-1">
                <p>{t("connect.link.step2")}</p>
                <LinkGuide ext={!linkFirst} />
              </div>
            </li>
            <li className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">3</span>
              <div className="min-w-0 flex-1 space-y-2">
                <p>{t("connect.link.step3")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={pasteLink} disabled={busy || !linkStarted}><AppIcon n="copy" /> {t("connect.link.paste")}</Button>
                </div>
                <Input dir="ltr" aria-label={t("connect.link.field")} placeholder="moodlemobile://token=…" value={appLink} disabled={!linkStarted || busy}
                  onChange={(e) => onLinkInput(e.target.value)} />
                {linkMsg && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{linkMsg}</div>}
              </div>
            </li>
          </ol>
          <p className="text-xs text-slate-500">{t("connect.link.note")}</p>
          <p className="text-xs text-slate-500">{t("connect.link.notConfigured")}</p>
        </section>;

  // One click with the extension is the way on a computer. Everything else waits, folded, below it.
  const extFirst = !noKey && !blocked && !linkFirst && family !== "other";
  const [other, setOther] = useState(() => linkStarted || (!store && !hasExtension()));
  const open = !extFirst || other;
  const host = (() => { try { return new URL(siteUrl).host; } catch { return ""; } })();

  const extPanel = (
      <section aria-labelledby="ext-install" className="space-y-3 rounded-2xl border border-brand-100 bg-brand-50 p-5">
        <div>
          <h2 id="ext-install" className="text-lg font-bold text-slate-900">{t("connect.ext.title")}</h2>
          <p className="text-sm text-slate-600">{t("connect.ext.body")}</p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-slate-700">
          {(["sso", "sync", "safe"] as const).map((k) => <li key={k} className="flex items-center gap-1.5"><AppIcon n="check" className="text-emerald-600" /> {t(`connect.ext.${k}`)}</li>)}
        </ul>
        <ExtensionGuide bare onDetected={onExtFound} onInstall={onInstall} />
      </section>
  );

  if (done !== null) return <Suspense fallback={null}><AfterConnect count={done} onDone={go} /></Suspense>;
  if (bridge) return (
    <Card className="mx-auto max-w-md">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-slate-100" />}>
        {join ? <JoinVault provider={gdrive} onDone={() => { toast(t("joinVault.joined"), 5000); go(""); }} />
          : <Bridge inDialog={isDemo()} institution={instId === FIRST.id ? undefined : instId} onHere={() => { stayOnPhone(); setBridge(false); scrollTo(0, 0); }} onRestore={google && !isDemo() ? restore : undefined} />}
      </Suspense>
      {msg && <div className="mt-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </Card>
  );

  return (
    <>
    {send && <Suspense fallback={null}><ToComputer institution={instId} onClose={() => setSend(false)} /></Suspense>}
    {stage && <ConnectProgress stage={stage} site={host} />}
    <Card className="mx-auto max-w-xl">
      <form onSubmit={submit} className="space-y-4">
        <h1 className="text-2xl font-extrabold">{t("connect.title")}</h1>
        <Field label={t("connect.institution")}>
          <Select value={picked ? inst?.id ?? "custom" : ""} onChange={(e) => { choose(e.target.value); step("connect-pick", e.target.value); }}>
            {!picked && <option value="" disabled>{t("connect.pickFirst")}</option>}
            {byCountry.map(([country, list]) => (
              <optgroup key={country} label={country === "XX" ? "Demo" : new Intl.DisplayNames([lang], { type: "region" }).of(country) ?? country}>
                {list.map((i) => <option key={i.id} value={i.id}>{i.name[lang]}{i.verified ? "" : ` (${t("connect.experimental")})`}</option>)}
              </optgroup>
            ))}
            <option value="custom">{t("connect.custom")}</option>
          </Select>
        </Field>
        {picked ? <>
        {inst?.verified && !editUrl && siteUrl === resolveBaseUrl(inst) ? (
          <div className="-mt-2 text-xs text-slate-500">
            <p><bdi dir="ltr">{host}</bdi> · <button type="button" className="act" onClick={() => setEditUrl(true)}>{t("connect.changeUrl")}</button></p>
            {inst.notes && <p>{t(`inst.${inst.notes}`, { defaultValue: inst.notes })}</p>}
          </div>
        ) : <>
          <Field label={t("connect.siteUrl")} hint={inst && !inst.verified && inst.baseUrl ? <><AppIcon n="alert" /> {t("common.unverified")}</> : inst?.notes ? t(`inst.${inst.notes}`, { defaultValue: inst.notes }) : undefined}>
            <Input dir="ltr" type="url" required value={siteUrl} onChange={(e) => { setEditUrl(true); setSiteUrl(e.target.value); }} onFocus={() => setTyping(true)} onBlur={() => { setTimeout(() => setTyping(false), 250); setSiteUrl(moodleRoot(siteUrl)); }} />
          </Field>
          <AddressCheck siteUrl={siteUrl} onCanonical={setSiteUrl} />
        </>}
        {inst?.alert && <Alert tone="error">{t(`inst.${inst.alert}`)}</Alert>}
        {silent && (
          <div data-no-answer role="status"><Alert tone="warn">
            <p>{t("connect.noAnswer")}</p>
            <a className="act mt-1" href={addressIssueUrl(inst?.id ?? "custom", site)} target="_blank" rel="noopener noreferrer"><AppIcon n="external" /> {t("connect.noAnswerTell")}</a>
          </Alert></div>
        )}
        {inst && !inst.verified && !silent && (
          <Alert tone="info"><AppIcon n="flask" /> {t(inst.baseUrl ? "connect.unverifiedNote" : "connect.noAddressNote")}{" "}
            {vault.isUnlocked() && <button type="button" className="act" onClick={() => dispatchEvent(new Event("havruta:feedback-open"))}>{t("connect.unverifiedReport")}</button>}
          </Alert>
        )}
        {relogin && !inst?.ssoWantsUrl && <Alert tone="info"><AppIcon n="refresh" /> {t("connect.link.reloginSite")}</Alert>}
        {(noKey || blocked || tried) && <Suspense fallback={null}><SessionConnect siteUrl={site} show={blocked || tried} tried={tried} busy={busy} onLogin={() => void viaSession()} onStandalone={() => go("courses")} onExtension={onExtFound} /></Suspense>}
        {(blocked || tried) && !noKey && <p className="text-xs text-slate-600">{t("session.orToken")}</p>}
        {linkFirst && linkLogin}
        {(signIn === "ask" || signIn === "opened") && <section data-sign-in-first ref={intoView} role="status" className="space-y-3 rounded-2xl border border-brand-100 bg-brand-50 p-5">
          <p className="font-semibold text-slate-900"><AppIcon n="cap" /> {t("connect.signFirst.title")}</p>
          <p className="text-sm text-slate-700">{t("connect.signFirst.body")}</p>
          <Button type="button" className="min-h-12 w-full text-base" onClick={() => { window.open(`${site}${inst?.ssoWantsUrl}${encodeURIComponent(`${site}/my/`)}`, "_blank", "noopener"); setSignIn("opened"); }}>{t("connect.signFirst.open")}</Button>
        </section>}
        {extFirst && signIn !== "ask" && signIn !== "opened" && (hasExt ? (
          <section data-ext-ready className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
            <p role="status" className="font-semibold text-emerald-800"><AppIcon n="checkCircle" /> {t("connect.ext.ready")}</p>
            <Button type="button" className="min-h-12 w-full text-base md:min-h-12" onClick={viaExtension} disabled={busy || noAddress}><AppIcon n="cap" /> {t("connect.viaUniversity")}</Button>
            <p className="text-xs text-slate-600">{t("connect.autoHint")}</p>
            {store && extensionOutdated(extensionVersion(), storeVersion(family)) && <p className="text-xs text-amber-800"><AppIcon n="upload" /> {t("connect.extOutdated")} <a className="underline" href={store.url} target="_blank" rel="noopener noreferrer" onClick={onInstall}>{t(`extGuide.install.${store.id}`)}</a></p>}
          </section>
        ) : extPanel)}
        {onPhone() && <button type="button" onClick={() => setSend(true)} className="min-h-11 w-full rounded-lg border border-slate-200 px-3 text-start text-sm font-medium text-brand-700 hover:bg-slate-50"><AppIcon n="send" /> {t("bridge.connectHint")}</button>}
        {extFirst && <button type="button" data-connect-other aria-expanded={open} onClick={() => setOther(!other)}
          className="flex min-h-11 w-full items-center gap-2 border-t border-slate-100 pt-2 text-start text-sm font-medium text-slate-600 hover:text-slate-900">
          <span className="min-w-0 flex-1">{t("connect.ext.other")}</span><AppIcon n="chevron" className={`transition ${open ? "rotate-180" : ""}`} /></button>}
        {open && <>
          {family === "other" && !onPhone() && !linkFirst && !noKey && !blocked && (
            <div data-ext-elsewhere className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50 p-4">
              <AppIcon n="puzzle" className="text-xl text-brand-700" />
              <p className="min-w-0 flex-1 basis-56 text-sm text-slate-600"><b className="block font-semibold text-slate-900">{t("connect.ext.elsewhere")}</b>{t("connect.ext.elsewhereBody")}</p>
              <Button type="button" variant="subtle" onClick={() => void navigator.clipboard.writeText(`${location.origin}${location.pathname}`).then(() => toast(t("bridge.copied")), () => {})}><AppIcon n="copy" /> {t("connect.ext.copyAddress")}</Button>
            </div>
          )}
          {!linkFirst && linkLogin}
          {!noKey && <div>
            <span className="text-sm font-medium text-slate-700">{t("connect.otherMethods")}</span>
            {canPassword && <Tabs value={method} onChange={setMethod} items={[{ id: "password", label: t("connect.password") }, { id: "token", label: t("connect.token") }]} />}
          </div>}
          {noKey ? null : usePassword ? (
            <>
              <Field label={t("connect.username")}><Input dir="ltr" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
              <Field label={t("connect.passwordField")} hint={t("connect.passwordNote")}><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            </>
          ) : (
            <>
              <Field label={t("connect.tokenField")}><Input dir="ltr" required value={token} onChange={(e) => setToken(e.target.value)} /></Field>
            </>
          )}
          {!noKey && !usePassword && <Alert tone="info"><b>{t("connect.ssoTitle")}</b> {t("connect.ssoBody")}</Alert>}
        </>}
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="flex gap-2">
          {!noKey && open && <Button type="submit" disabled={busy}>{busy ? t("common.loading") : t("connect.submit")}</Button>}
          <Button type="button" variant="ghost" onClick={() => go("")}>{t("common.cancel")}</Button>
          <Button type="button" variant="ghost" onClick={() => go("courses")}>{t("connect.solo")}</Button>
        </div>
        </> : <Button type="button" variant="ghost" onClick={() => go("courses")}>{t("connect.solo")}</Button>}
        {!isDemo() && <div className="border-t border-slate-100 pt-3 text-sm">
          <p className="text-slate-600">{t("pair.connectHint")} {onPhone()
            ? <button type="button" onClick={() => { setBridge(true); scrollTo(0, 0); }} className="act"><AppIcon n="qr" /> {t("bridge.scanLink")}</button>
            : <a href="#/settings#set-google" className="font-medium text-brand-700 hover:underline">{t("bridge.cloudLink")}</a>}</p>
          <details className="text-xs text-slate-500">
            <summary className="flex min-h-9 cursor-pointer items-center">{t("pair.pasteLabel")}</summary>
            <Input dir="ltr" className="mt-1" placeholder="https://havruta-app.github.io/#pair=…" aria-label={t("pair.pasteLabel")}
              onChange={(e) => { const v = e.target.value; if (v.length > 30) { if (storePairLink(v)) location.reload(); else setMsg({ tone: "error", text: t("pair.pasteBad") }); } }} />
          </details>
        </div>}
        <div className="border-t border-slate-100 pt-3 text-center"><StuckHelp institution={inst?.id ?? "custom"} method={hasExt ? "extension" : linkStarted ? "copy-link" : usePassword ? "password" : "browser"} /></div>
      </form>
    </Card>
    </>
  );
}

/** Once per device, on a computer, and only where Google can be connected and no cloud is yet. */
async function offerGoogle() {
  if (isDemo() || (await getKV("gsync.offered", false)) || (await getKV("cloud.active", null)) || !(await gdrive.available())) return false;
  await setKV("gsync.offered", true);
  return true;
}

const STAGES = ["checking", "courses", "roles", "assignments", "deadlines", "grades"] as const;
type Stage = (typeof STAGES)[number];

/** Full-screen "connecting…" panel with the steps of the first sync, so it never looks stuck. */
function ConnectProgress({ stage, site }: { stage: Stage; site: string }) {
  const { t } = useTranslation();
  const at = STAGES.indexOf(stage);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true);
  // Portal to <body>: the page wrapper animates with a transform, which would anchor "fixed" to it.
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-live="polite" aria-label={t("connect.progress.title")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm animate-fade-up rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <span aria-hidden className="h-8 w-8 shrink-0 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
          <div className="min-w-0">
            <h2 className="font-bold">{t("connect.progress.title")}</h2>
            {site && <p className="truncate text-xs text-slate-500" dir="ltr">{site}</p>}
          </div>
        </div>
        <ol className="mt-4 space-y-2 text-sm">
          {STAGES.map((s, i) => (
            <li key={s} className={`flex items-center gap-2 ${i > at ? "text-slate-400" : i === at ? "font-semibold text-slate-900" : "text-slate-600"}`}>
              <span aria-hidden className="w-5 text-center">{i < at ? <AppIcon n="checkCircle" /> : i === at ? <AppIcon n="hourglass" /> : <AppIcon n="circle" />}</span>
              {t(`connect.progress.${s}`)}
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs text-slate-500">{t("connect.progress.note")}</p>
      </div>
    </div>,
    document.body,
  );
}
