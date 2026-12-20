import { useLiveQuery } from "dexie-react-hooks";
import { CoursePrefsCard, HiddenCourses } from "../components/CourseNameEdit";
import { StuckHelp } from "../components/StuckHelp";
import { toast } from "../components/fx";
import { HIDE_KEY, SHOW_EVENT, showFeedbackBubble } from "../components/FeedbackBubble";
import { startTour } from "../tour/steps";
import { LocalBackupCard } from "../components/LocalBackup";
import { OutboxCard } from "../components/OutboxCard";
import { StorageCard } from "../components/StorageCard";
import { ModerationStatus } from "../components/ModerationUI";
import { ownerEnabled } from "../config/owner";
import { Suspense, lazy, useEffect, useState } from "react";
const NotesAppsCard = lazy(() => import("../components/NotesApps").then((m) => ({ default: m.NotesAppsCard })));
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { db, exportSnapshot, getKV, importSnapshot, setKV } from "../db/db";
import { vault } from "../crypto/vault";
import { DEFAULT_LLM, MODELS, getLlmSettings, keyName, monthSpend, type LlmSettings, type Provider } from "../llm/client";
import { CloudSettings } from "../components/CloudSettings";
import { ReminderSettings } from "../components/Reminders";
import { LiveCalendar } from "../components/LiveCalendar";
import { MoodleCheck } from "../components/MoodleCheck";
import { NetworkCheck } from "../components/NetworkCheck";
import { DebugLogCard } from "../components/DebugLogCard";
import { RecoveryKeyCard } from "../components/RecoveryKey";
import { AnimatedLogo } from "../components/fx";
import { PairPhoneCard } from "../components/Pairing";
import { LookSettings } from "../components/LookSettings";
import { DEFAULT_RELAYS, relays } from "../social/nostr";
import { Alert, Button, Card, Field, Input, Select, Textarea, errMsg } from "../components/ui";

const SECTIONS = [
  { id: "profile", icon: "👤" }, { id: "reminders", icon: "🔔" }, { id: "cloud", icon: "☁️" }, { id: "notesapps", icon: "📥" }, { id: "ai", icon: "✨" },
  { id: "checks", icon: "🩺" }, { id: "advanced", icon: "🛠️" }, { id: "outbox", icon: "📤" }, { id: "storage", icon: "🗄️" }, { id: "data", icon: "💾" },
] as const;

function CourseSettings() {
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  return <div className="space-y-3"><CoursePrefsCard courses={courses} /><HiddenCourses courses={courses} /></div>;
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  useEffect(() => {
    const id = sessionStorage.getItem("havruta.scrollTo");
    if (!id) return;
    sessionStorage.removeItem("havruta.scrollTo");
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
  }, []);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold text-brand-800">⚙️ {t("settings.title")}</h1>
      <nav aria-label={t("settings.jump")} className="sticky top-14 z-10 -mx-4 flex gap-1.5 overflow-x-auto bg-slate-50/90 px-4 py-2 backdrop-blur [scrollbar-width:none] sm:mx-0 sm:rounded-full sm:px-2">
        {SECTIONS.map((x) => (
          <a key={x.id} href={`#/settings`} onClick={(e) => { e.preventDefault(); document.getElementById(`set-${x.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            className="inline-flex min-h-9 items-center whitespace-nowrap rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 transition hover:text-brand-700 hover:ring-brand-600">
            <span aria-hidden>{x.icon}</span> {t(`settings.sections.${x.id}`)}
          </a>
        ))}
      </nav>
      <div id="set-profile" className="scroll-mt-28">
        <Card className="space-y-3">
          <h2 className="font-semibold">👤 {t("settings.sections.profile")}</h2>
          <KVInput k="settings.displayName" label={t("settings.displayName")} />
          <Field label={t("settings.language")}>
            <Select value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </Select>
          </Field>
          <LookSettings />
        </Card>
      </div>
      <div id="set-courses" className="scroll-mt-28"><CourseSettings /></div>
      <div id="set-pair" className="scroll-mt-28"><PairPhoneCard /></div>
      <div id="set-recovery" className="scroll-mt-28"><RecoveryKeyCard /></div>
      <div id="set-reminders" className="scroll-mt-28 space-y-4"><LiveCalendar /><ReminderSettings /></div>
      <div id="set-cloud" className="scroll-mt-28"><CloudSettings /></div>
      <div id="set-localbackup" className="scroll-mt-28"><LocalBackupCard /></div>
      <div id="set-notesapps" className="scroll-mt-28"><Suspense fallback={null}><NotesAppsCard /></Suspense></div>
      <div id="set-ai" className="scroll-mt-28"><AiSettings /></div>
      <div id="set-checks" className="scroll-mt-28 space-y-4"><MoodleCheck /><NetworkCheck /><DebugLogCard /></div>
      <div id="set-advanced" className="scroll-mt-28">
        <details className="group rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 p-5 font-semibold [&::-webkit-details-marker]:hidden">
            🛠️ {t("settings.network")} <span className="text-xs font-normal text-slate-500">({t("settings.advancedHint")})</span>
            <span aria-hidden className="ms-auto text-slate-400 transition group-open:rotate-180">⌄</span>
          </summary>
          <div className="space-y-3 border-t border-slate-100 p-5">
            <RelaysInput />
            <ProxyInput />
            <TurnInput />
            <KVInput k="settings.adManifestUrl" label={t("settings.ads")} ltr hint="./ads/manifest.json" />
            <ModerationStatus />
            {ownerEnabled() && <a href="#/admin" className="block text-end text-[11px] text-slate-300 hover:text-slate-500">admin</a>}
          </div>
        </details>
      </div>
      <div id="set-outbox" className="scroll-mt-28"><OutboxCard /></div>
      <div id="set-storage" className="scroll-mt-28"><StorageCard /></div>
      <div id="set-data" className="scroll-mt-28"><DataSettings /></div>
      <Card className="text-center">
        <AnimatedLogo size={40} className="mx-auto mb-2" />
        <h2 className="font-semibold">{t("settings.about")}</h2>
        <p className="text-sm text-slate-600">{t("settings.aboutBody")}</p>
        <p className="mt-2 text-xs text-slate-400" dir="ltr">{t("settings.version")}: {__APP_VERSION__}</p>
        <button type="button" onClick={() => { location.hash = "#/"; setTimeout(startTour, 300); }} className="mt-2 text-sm font-medium text-brand-700 underline-offset-2 hover:underline">🧭 {t("tour.replay")}</button>
        <StuckHelp className="mt-2" />
        <ShowHelpButton />
      </Card>
    </div>
  );
}

function KVInput({ k, label, ltr, hint }: { k: string; label: string; ltr?: boolean; hint?: string }) {
  const [v, setV] = useState("");
  useEffect(() => { getKV<string>(k, "").then(setV); }, [k]);
  return <Field label={label} hint={hint}><Input dir={ltr ? "ltr" : undefined} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => setKV(k, v.trim())} /></Field>;
}

/** Personal CORS proxy: https only, with a plain warning about what a proxy can see. */
function ProxyInput() {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  useEffect(() => { getKV<string>("settings.proxyUrl", "").then(setV); }, []);
  const bad = v.trim() !== "" && !/^https:\/\/[^/\s]+/i.test(v.trim());
  return (
    <div className="space-y-1.5">
      <Field label={t("settings.proxy")} hint={bad ? `⚠ ${t("settings.proxyHttps")}` : t("common.optional")}>
        <Input dir="ltr" type="url" placeholder="https://my-proxy.example.workers.dev" value={v} aria-invalid={bad}
          onChange={(e) => setV(e.target.value)} onBlur={() => setKV("settings.proxyUrl", v.trim())} />
      </Field>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">🛡️ {t("settings.proxyWarn")}{" "}
        <a className="font-medium underline" href="https://github.com/havruta-app/havruta-app.github.io/blob/main/tools/moodle-proxy-worker.js" target="_blank" rel="noopener noreferrer">{t("settings.proxyTemplate")}</a>
      </p>
    </div>
  );
}

/** Optional TURN server for live study rooms on networks that block direct peer connections. */
function TurnInput() {
  const { t } = useTranslation();
  const [v, setV] = useState({ urls: "", username: "", credential: "" });
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; ms: number } | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { vault.get("turn").then((s) => { if (s) setV(JSON.parse(s)); }).catch(() => {}); }, []);
  return (
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("room.turnTitle")}</summary>
      <p className="my-2 text-xs text-slate-500">{t("room.turnHint")}</p>
      <form className="grid grid-cols-1 gap-2 sm:grid-cols-3" onSubmit={async (e) => {
        e.preventDefault();
        if (v.urls.trim()) await vault.set("turn", JSON.stringify({ ...v, urls: v.urls.trim() }));
        else await vault.remove("turn");
        setSaved(true);
      }}>
        <Input dir="ltr" placeholder="turns:turn.example.com:443" value={v.urls} onChange={(e) => { setV({ ...v, urls: e.target.value }); setSaved(false); }} aria-label="TURN URL" />
        <Input dir="ltr" placeholder={t("room.turnUser")} value={v.username} onChange={(e) => { setV({ ...v, username: e.target.value }); setSaved(false); }} />
        <Input dir="ltr" type="password" placeholder={t("room.turnPass")} value={v.credential} onChange={(e) => { setV({ ...v, credential: e.target.value }); setSaved(false); }} />
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <Button type="submit" variant="subtle">{saved ? t("common.saved") : t("cloud.save")}</Button>
          <Button type="button" variant="ghost" disabled={!v.urls || testing} onClick={async () => {
            setTesting(true); setTest(null);
            const { testTurn } = await import("../social/rtc");
            setTest(await testTurn(v)); setTesting(false);
          }}>🧪 {testing ? t("room.turnTesting") : t("room.turnTest")}</Button>
          {test && <span className={`text-xs ${test.ok ? "text-emerald-700" : "text-red-700"}`}>{test.ok ? t("room.turnOk", { ms: test.ms }) : t("room.turnFail")}</span>}
        </div>
        <p className="text-xs text-slate-500 sm:col-span-3">{t("room.turnGuide")}</p>
      </form>
    </details>
  );
}

function RelaysInput() {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  useEffect(() => { relays().then((r) => setV(r.join("\n"))); }, []);
  return (
    <Field label={t("settings.relays")}>
      <Textarea dir="ltr" rows={4} value={v} onChange={(e) => setV(e.target.value)} onBlur={async () => {
        const list = v.split("\n").map((s) => s.trim()).filter((s) => s.startsWith("wss://"));
        // Save only a real change, so later default updates still reach users who never edited the list.
        if (list.join() !== (await relays()).join()) await setKV("settings.relays", list.length && list.join() !== DEFAULT_RELAYS.join() ? list : null);
      }} />
    </Field>
  );
}

function AiSettings() {
  const { t } = useTranslation();
  const [s, setS] = useState<LlmSettings>(DEFAULT_LLM);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [spent, setSpent] = useState(0);
  const [msg, setMsg] = useState("");

  useEffect(() => { getLlmSettings().then(setS); monthSpend().then(setSpent); }, []);
  useEffect(() => { vault.get(keyName(s.provider)).then((k) => setHasKey(!!k)); }, [s.provider]);

  const update = async (patch: Partial<LlmSettings>) => {
    const next = { ...s, ...patch };
    if (patch.provider) next.model = MODELS[patch.provider][0].id;
    setS(next);
    await setKV("settings.llm", next);
  };

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">✨ {t("settings.ai")}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("settings.provider")}>
          <Select value={s.provider} onChange={(e) => update({ provider: e.target.value as Provider })}>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Google Gemini</option>
          </Select>
        </Field>
        <Field label={t("settings.model")}>
          {s.provider === "anthropic" ? (
            <Select value={s.model} onChange={(e) => update({ model: e.target.value })}>
              {MODELS.anthropic.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </Select>
          ) : <Input dir="ltr" value={s.model} onChange={(e) => update({ model: e.target.value })} />}
        </Field>
      </div>
      <Field label={t("settings.apiKey")} hint={t("settings.keyHint")}>
        <div className="flex gap-2">
          <Input dir="ltr" type="password" autoComplete="off" placeholder={hasKey ? "••••••••" : ""} value={key} onChange={(e) => setKey(e.target.value)} />
          <Button onClick={async () => { if (!key.trim()) return; await vault.set(keyName(s.provider), key.trim()); setKey(""); setHasKey(true); setMsg(t("settings.keySaved")); }}>{t("common.save")}</Button>
          {hasKey && <Button variant="ghost" onClick={async () => { await vault.remove(keyName(s.provider)); setHasKey(false); }}>{t("common.delete")}</Button>}
        </div>
      </Field>
      <Field label={t("settings.budget")}>
        <Input type="number" min={0} step={1} value={s.monthlyBudgetUsd} onChange={(e) => update({ monthlyBudgetUsd: Number(e.target.value) })} />
      </Field>
      <p className="text-xs text-slate-500">{t("settings.spent", { amount: spent.toFixed(2) })}</p>
      {msg && <Alert tone="success">{msg}</Alert>}
    </Card>
  );
}

function DataSettings() {
  const { t } = useTranslation();
  const [msg, setMsg] = useState("");
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">💾 {t("settings.data")}</h2>
      <div className="flex flex-wrap gap-2">
        <Button variant="subtle" onClick={async () => {
          const blob = new Blob([JSON.stringify({ snapshot: await exportSnapshot(), vault: await vault.exportBlob() })], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `havruta-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        }}>{t("settings.export")}</Button>
        <label className="inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium hover:bg-slate-50">
          {t("settings.import")}
          <input type="file" accept="application/json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { const j = JSON.parse(await f.text()); await importSnapshot(j.snapshot ?? j); setMsg(t("settings.imported")); } catch (err) { setMsg(errMsg(err)); }
          }} />
        </label>
        <Button variant="subtle" className="!border-red-200 !text-red-700 hover:!bg-red-50" onClick={async () => { if (confirm(t("settings.wipeAllConfirm"))) { await db.delete(); localStorage.clear(); location.reload(); } }}>{t("settings.wipeAll")}</Button>
      </div>
      {msg && <Alert tone="info">{msg}</Alert>}
    </Card>
  );
}

function ShowHelpButton() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === "1");
  useEffect(() => { const on = () => setHidden(false); addEventListener(SHOW_EVENT, on); return () => removeEventListener(SHOW_EVENT, on); }, []);
  if (!hidden) return null;
  return <button type="button" onClick={() => { showFeedbackBubble(); toast(t("feedback.shown")); }} className="mt-2 block w-full text-sm font-medium text-brand-700 underline-offset-2 hover:underline">💬 {t("feedback.show")}</button>;
}
