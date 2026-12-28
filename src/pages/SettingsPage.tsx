import { usePane } from "../workspace/pane";
import { MODULES, setModule, useModulesOff } from "../modules";
import { toast } from "../components/fx";
import { useLiveQuery } from "dexie-react-hooks";
import { CoursePrefsCard } from "../components/CourseNameEdit";
import { HiddenCourses, RemovedCourses } from "../components/HiddenCourses";
import { StuckHelp } from "../components/StuckHelp";
import { startTour } from "../tour/state";
import { LocalBackupCard } from "../components/LocalBackup";
import { OutboxCard } from "../components/OutboxCard";
import { StorageCard } from "../components/StorageCard";
import { ModerationStatus } from "../components/ModerationUI";
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
const SessionSettings = lazy(() => import("../components/SessionMode").then((m) => ({ default: m.SessionSettings })));
const GoogleSync = lazy(() => import("../components/GoogleSync"));
const NotifyCenter = lazy(() => import("../components/NotifyCenter"));
const WhatsNewDialog = lazy(() => import("../version/WhatsNew").then((m) => ({ default: m.WhatsNewDialog })));
const NotesAppsCard = lazy(() => import("../components/NotesApps").then((m) => ({ default: m.NotesAppsCard })));
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { db, getKV, setKV } from "../db/db";
import { exportSnapshot, importSnapshot } from "../db/snapshot";
import { vault } from "../crypto/vault";
import { isDemo } from "../demo/mode";
import { DEFAULT_LLM, MODELS, getLlmSettings, keyName, monthSpend, priceOf, type LlmSettings, type Provider } from "../llm/client";
import { CloudSettings } from "../components/CloudSettings";
import { ReminderSettings } from "../components/Reminders";
import { LiveCalendar } from "../components/LiveCalendar";
import { MoodleCheck } from "../components/MoodleCheck";
import { NetworkCheck } from "../components/NetworkCheck";
import { DebugLogCard } from "../components/DebugLogCard";
import { UsageCard } from "../components/UsageCard";
import { RecoveryKeyCard } from "../components/RecoveryKey";
import { AnimatedLogo } from "../components/fx";
import { PairPhoneCard } from "../components/Pairing";
import { ProfileCard } from "../components/ProfileCard";
import { LookSettings } from "../components/LookSettings";
import { DEFAULT_RELAYS, relays } from "../social/nostr";
import { Alert, Button, Card, Field, Input, Select, Textarea, errMsg, PageTitle } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";

/** Settings groups: each opens and closes on its own; `ids` are the anchors other screens jump to. */
const MyDevices = lazy(() => import("../sync/MyDevices"));
const GROUPS = [
  { id: "profile", icon: "user", tone: "sky", ids: ["set-profile"] },
  { id: "courses", icon: "book", tone: "amber", ids: ["set-courses"] },
  { id: "devices", icon: "phone", tone: "mint", ids: ["set-pair", "set-google", "set-cloud", "set-devices", "set-localbackup", "set-recovery", "set-storage"] },
  { id: "reminders", icon: "bell", tone: "rose", ids: ["set-reminders"] },
  { id: "ai", icon: "sparkles", tone: "violet", ids: ["set-ai"] },
  { id: "notesapps", icon: "download", tone: "teal", ids: ["set-notesapps"] },
  { id: "checks", icon: "pulse", tone: "slate", ids: ["set-checks", "set-outbox"] },
  { id: "advanced", icon: "tools", tone: "slate", ids: ["set-advanced"] },
  { id: "data", icon: "save", tone: "slate", ids: ["set-data"] },
] as const;
type GroupId = (typeof GROUPS)[number]["id"];
const OPEN_KEY = "havruta.settings.open";

function SettingsGroup({ id, open, onToggle, children }: { id: GroupId; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const g = GROUPS.find((x) => x.id === id)!;
  return (
    <section id={`grp-${id}`} className="scroll-mt-28" aria-labelledby={`grp-${id}-h`}>
      <h2 id={`grp-${id}-h`} className="m-0">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`grp-${id}-body`}
          className="row flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-start">
          <IconBadge n={g.icon} tone={g.tone} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-slate-900">{t(`settings.groups.${id}.title`)}</span>
            <span className="block truncate text-xs font-normal text-slate-500">{t(`settings.groups.${id}.desc`)}</span>
          </span>
          <span aria-hidden className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span>
        </button>
      </h2>
      {open && <div id={`grp-${id}-body`} className="space-y-4 bg-slate-50 px-3 py-4 sm:px-4">{children}</div>}
    </section>
  );
}

function CourseSettings() {
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  return <div className="space-y-3"><CoursePrefsCard courses={courses} /><HiddenCourses courses={courses} /><RemovedCourses /></div>;
}

export function SettingsPage() {
  const [news, setNews] = useState(false);
  const pane = usePane();
  const modsOff = useModulesOff();
  const { t, i18n } = useTranslation();
  const [openIds, setOpenIds] = useState<GroupId[]>(() => { try { const v: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]"); return Array.isArray(v) ? v as GroupId[] : []; } catch { return []; } });
  const store = (ids: GroupId[]) => { setOpenIds(ids); localStorage.setItem(OPEN_KEY, JSON.stringify(ids)); };
  const isOpen = (id: GroupId) => openIds.includes(id);
  const toggle = (id: GroupId) => store(isOpen(id) ? openIds.filter((x) => x !== id) : [...openIds, id]);
  const setAll = (open: boolean) => store(open ? GROUPS.map((g) => g.id) : []);
  // Other screens ask for a card ("set-cloud", or a link to #/settings#set-cloud): open its group and scroll to it.
  useEffect(() => {
    const jump = () => {
      const id = sessionStorage.getItem("havruta.scrollTo") ?? /^#\/settings#([\w-]+)$/.exec(pane.hash())?.[1];
      if (!id) return;
      sessionStorage.removeItem("havruta.scrollTo");
      const g = GROUPS.find((x) => (x.ids as readonly string[]).includes(id));
      if (g) setOpenIds((cur) => { const next = cur.includes(g.id) ? cur : [...cur, g.id]; localStorage.setItem(OPEN_KEY, JSON.stringify(next)); return next; });
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
    };
    jump();
    addEventListener("havruta:settings-jump", jump);
    const off = pane.listen(jump);
    return () => { removeEventListener("havruta:settings-jump", jump); off(); };
  }, []);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle n="gear" tone="slate">{t("settings.title")}</PageTitle>
      <div className="flex items-center gap-3 text-sm">
        <span className="text-slate-500">{t("settings.groupsHint")}</span>
        <button type="button" className="act ms-auto" onClick={() => setAll(openIds.length < GROUPS.length)}>
          {openIds.length < GROUPS.length ? t("settings.openAll") : t("settings.closeAll")}
        </button>
      </div>
      <div className="card rows overflow-hidden rounded-2xl bg-white shadow-sm">
      <SettingsGroup id="profile" open={isOpen("profile")} onToggle={() => toggle("profile")}>
        <Card className="space-y-3" >
          <div id="set-profile" className="scroll-mt-28 space-y-3">
            <ProfileCard />
            <Field label={<><AppIcon n="globe" /> {t("settings.language")}</>}>
              <Select value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </Select>
            </Field>
            <LookSettings />
          </div>
        </Card>
      </SettingsGroup>
      <SettingsGroup id="courses" open={isOpen("courses")} onToggle={() => toggle("courses")}>
        <div id="set-courses" className="scroll-mt-28"><CourseSettings /></div>
        <Card className="space-y-2">
          <h2 className="font-semibold"><AppIcon n="puzzle" /> {t("modules.title")}</h2><p className="text-xs text-slate-500">{t("modules.hint")}</p>
          {MODULES.map((m) => <label key={m} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={!modsOff.includes(m)} onChange={(e) => void setModule(m, e.target.checked)} />{t(`modules.${m}`)}</label>)}
        </Card>
        <a href="#/campus" className="block card rounded-2xl bg-white p-4 text-sm shadow-sm hover:bg-slate-50"><span className="font-semibold"><AppIcon n="building" /> {t("campus.title")}</span><span className="block text-xs text-slate-500">{t("campus.settings")}</span></a>
        {!modsOff.includes("hours") && <a href="#/hours" className="block card rounded-2xl bg-white p-4 text-sm shadow-sm hover:bg-slate-50"><span className="font-semibold"><AppIcon n="users" /> {t("hours.title")}</span><span className="block text-xs text-slate-500">{t("hours.setSub")}</span></a>}
        {!modsOff.includes("miluim") && <a href="#/miluim" className="block card rounded-2xl bg-white p-4 text-sm shadow-sm hover:bg-slate-50"><span className="font-semibold"><AppIcon n="medal" /> {t("miluim.title")}</span><span className="block text-xs text-slate-500">{t("miluim.setSub")}</span></a>}
      </SettingsGroup>
      <SettingsGroup id="devices" open={isOpen("devices")} onToggle={() => toggle("devices")}>
        <div id="set-pair" className="scroll-mt-28"><PairPhoneCard /></div>
        <Suspense fallback={null}><SessionSettings /></Suspense>
        <div id="set-google" className="scroll-mt-28"><Suspense fallback={null}><GoogleSync /></Suspense></div>
        <div id="set-cloud" className="scroll-mt-28"><CloudSettings /></div>
        {!isDemo() && <div id="set-devices" className="scroll-mt-28"><Suspense fallback={null}><MyDevices /></Suspense></div>}
        <div id="set-localbackup" className="scroll-mt-28"><LocalBackupCard /></div>
        <div id="set-recovery" className="scroll-mt-28"><RecoveryKeyCard /></div>
        <div id="set-storage" className="scroll-mt-28"><StorageCard /></div>
      </SettingsGroup>
      <SettingsGroup id="reminders" open={isOpen("reminders")} onToggle={() => toggle("reminders")}>
        <div id="set-reminders" className="scroll-mt-28 space-y-4"><Suspense fallback={null}><NotifyCenter /></Suspense><ReminderSettings /><LiveCalendar /></div>
      </SettingsGroup>
      <SettingsGroup id="ai" open={isOpen("ai")} onToggle={() => toggle("ai")}>
        <div id="set-ai" className="scroll-mt-28"><AiSettings /></div>
      </SettingsGroup>
      <SettingsGroup id="notesapps" open={isOpen("notesapps")} onToggle={() => toggle("notesapps")}>
        <div id="set-notesapps" className="scroll-mt-28"><Suspense fallback={null}><NotesAppsCard /></Suspense></div>
      </SettingsGroup>
      <SettingsGroup id="checks" open={isOpen("checks")} onToggle={() => toggle("checks")}>
        <div id="set-checks" className="scroll-mt-28 space-y-4"><MoodleCheck /><NetworkCheck /><DebugLogCard /><UsageCard /></div>
        <div id="set-outbox" className="scroll-mt-28"><OutboxCard /></div>
      </SettingsGroup>
      <SettingsGroup id="advanced" open={isOpen("advanced")} onToggle={() => toggle("advanced")}>
        <div id="set-advanced" className="scroll-mt-28">
          <Card className="space-y-3">
            <p className="text-xs text-slate-500">{t("settings.advancedHint")}</p>
            <RelaysInput />
            <ProxyInput />
            <TurnInput />
            <KVInput k="settings.adManifestUrl" label={t("settings.ads")} ltr hint="./ads/manifest.json" />
            <ModerationStatus />
          </Card>
        </div>
      </SettingsGroup>
      <SettingsGroup id="data" open={isOpen("data")} onToggle={() => toggle("data")}>
        <div id="set-data" className="scroll-mt-28 space-y-4"><div data-learned-card><LearnedCard /></div><DataSettings /></div>
      </SettingsGroup>
      </div>
      <Card className="text-center">
        <AnimatedLogo size={40} className="mx-auto mb-2" />
        <h2 className="font-semibold">{t("settings.about")}</h2>
        <p className="text-sm text-slate-600">{t("settings.aboutBody")}</p>
        <p className="mt-2 text-xs text-slate-400" dir="ltr">{t("settings.version")}: {__RELEASE__} ({__APP_VERSION__})</p>
        <button type="button" onClick={() => { location.hash = "#/"; setTimeout(startTour, 300); }} className="act mt-2"><AppIcon n="compass" /> {t("tour.replay")}</button>
        <button type="button" onClick={() => setNews(true)} className="act ms-3 mt-2"><AppIcon n="sparkles" /> {t("whatsNew.title")}</button>
        {news && <Suspense fallback={null}><WhatsNewDialog onClose={() => setNews(false)} /></Suspense>}
        <StuckHelp className="mt-2" />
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
      <Field label={t("settings.proxy")} hint={bad ? <><AppIcon n="alert" /> {t("settings.proxyHttps")}</> : t("common.optional")}>
        <Input dir="ltr" type="url" placeholder="https://my-proxy.example.workers.dev" value={v} aria-invalid={bad}
          onChange={(e) => setV(e.target.value)} onBlur={() => setKV("settings.proxyUrl", v.trim())} />
      </Field>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200"><AppIcon n="shield" /> {t("settings.proxyWarn")}{" "}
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
          }}><AppIcon n="flask" /> {testing ? t("room.turnTesting") : t("room.turnTest")}</Button>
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

  // Costs are known only for the listed models; for any other the budget can't be kept, so say so.
  const model = MODELS[s.provider].find((m) => m.id === s.model && m.outPerM > 0), guess = model?.estimated ? model : undefined, listed = !!model && !guess, priced = !!priceOf(s);
  const own = s.prices?.[s.model] ?? { in: guess?.inPerM ?? 0, out: guess?.outPerM ?? 0 };
  const price = (k: "in" | "out") => (
    <Field label={t(`settings.price.${k}`)}>
      <Input type="number" min={0} step="any" dir="ltr" value={own[k] || ""} onChange={(e) => update({ prices: { ...s.prices, [s.model]: { ...own, [k]: Math.max(0, Number(e.target.value)) } } })} />
    </Field>
  );
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="sparkles" /> {t("settings.ai")}</h2>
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
      {!listed && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-own-price>{price("in")}{price("out")}</div>}
      {guess && !s.prices?.[s.model] && <p className="text-xs text-slate-600" data-estimated>{t("settings.estimated")}</p>}
      <Field label={t("settings.budget")}>
        <Input type="number" min={0} step={1} disabled={!priced} value={s.monthlyBudgetUsd} onChange={(e) => update({ monthlyBudgetUsd: Number(e.target.value) })} />
      </Field>
      <p className="text-xs text-slate-500">{priced ? t("settings.spent", { amount: spent.toFixed(2) }) : t("settings.noPrice")}</p>
      {msg && <Alert tone="success">{msg}</Alert>}
    </Card>
  );
}

/** What the student's own corrections taught, and one button to forget it. */
function LearnedCard() {
  const { t } = useTranslation(), n = useLiveQuery(() => db.algoFeedback.count(), []) ?? 0;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="bulb" /> {t("learned.title")}</h2>
      <p className="text-xs text-slate-500">{t("learned.hint")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">{n ? t("learned.count", { count: n }) : t("learned.none")}</span>
        <Button variant="subtle" disabled={!n} onClick={async () => { await (await import("../algorithms/feedback")).forget(); toast(t("learned.done")); }}>{t("learned.reset")}</Button>
      </div>
    </Card>
  );
}

function DataSettings() {
  const { t } = useTranslation();
  const [msg, setMsg] = useState("");
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="save" /> {t("settings.data")}</h2>
      <p className="text-xs text-slate-500">{t("settings.dataHint")}</p>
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
            try { const j = JSON.parse(await f.text()); const snap = j.snapshot ?? j; await importSnapshot(snap); setMsg(t(snap.sealedGrades && !(await vault.openJSON(snap.sealedGrades)) ? "settings.importedNoGrades" : "settings.imported")); } catch (err) { setMsg(errMsg(err)); }
          }} />
        </label>
        <Button variant="subtle" className="!border-red-200 !text-red-700 hover:!bg-red-50" onClick={async () => { if (confirm(t(isDemo() ? "demo.resetConfirm" : "settings.wipeAllConfirm"))) await (await import("../db/wipe")).wipeDevice(); }}>{t("settings.wipeAll")}</Button>
      </div>
      {msg && <Alert tone="info">{msg}</Alert>}
    </Card>
  );
}
