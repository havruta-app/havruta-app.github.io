import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Account } from "../db/db";
import { accountLabel } from "../moodle/institutions";
import {
  DEFAULT_OFFSETS, OFFSET_CHOICES, buildIcs, checkReminders, downloadIcs, googleCalendarUrl, notificationsSupported,
  reminderSettings, setOverride, siteUrl, timeLeftText, upcoming, OVERRIDES_KEY, type DueItem, type OverrideReason,
} from "../reminders";
import { Alert, Button, Card, formatDate } from "./ui";
import { badgeSupported, updateBadge } from "../pwa/badge";
import { AppIcon } from "./ui/AppIcons";

const KIND_ICON: Record<string, string> = { assign: "clipboard", quiz: "help", forum: "chat", groupselect: "users", scheduler: "calendar", h5pactivity: "target", data: "archive", workshop: "tools", lesson: "book", choice: "checkSquare", feedback: "copy" };

function useSettings() {
  return useLiveQuery(() => reminderSettings(), []) ?? { enabled: false, offsets: DEFAULT_OFFSETS };
}

/** Ask for notification permission (must come from a click) and turn reminders on. */
async function enable(): Promise<"granted" | "denied" | "unsupported"> {
  if (!notificationsSupported()) return "unsupported";
  const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (p !== "granted") return "denied";
  await setKV("reminders.enabled", true);
  return "granted";
}

const REASONS: OverrideReason[] = ["miluim", "extension", "medical", "personal"];
const toLocalInput = (sec: number) => { const d = new Date(sec * 1000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/** The personal dates, live: lists that show deadlines re-read when one changes. */
export function useOverrides() {
  return useLiveQuery(() => getKV<Record<string, import("../reminders").DueOverride>>(OVERRIDES_KEY, {}), []) ?? {};
}

/** Personal extension / miluim: a date only for me. Stays on this device, sealed in backups, never posted. */
export function ExtendDeadline({ item, onClose }: { item: DueItem; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const original = item.originalDue ?? item.due;
  const [when, setWhen] = useState(toLocalInput(item.due === original ? item.due + 7 * 86400 : item.due));
  const [reason, setReason] = useState<OverrideReason>(item.overrideReason ?? "miluim");
  const [note, setNote] = useState("");
  const sec = Math.floor(new Date(when).getTime() / 1000);
  return (
    <div className="mt-1 space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs">
      <div className="text-slate-600">{t("extend.original")}: {formatDate(original * 1000, i18n.language)}</div>
      <label className="block">{t("extend.newDate")}
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-0.5 block w-full rounded border border-slate-300 bg-white px-2 py-1" />
      </label>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("extend.reason")}>
        {REASONS.map((r) => (
          <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)}
            className={`rounded-full px-2 py-0.5 ${reason === r ? "bg-violet-700 text-white" : "bg-white text-slate-700"}`}>{t(`extend.r.${r}`)}</button>
        ))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder={t("extend.note")} className="block w-full rounded border border-slate-300 bg-white px-2 py-1" />
      <p className="text-slate-500"><AppIcon n="lock" /> {t("extend.private")} <a href="#/miluim" className="font-medium text-brand-700 hover:underline"><AppIcon n="medal" /> {t("miluim.open")}</a></p>
      <div className="flex gap-1">
        <Button className="!px-2 !py-1 text-xs" disabled={!Number.isFinite(sec)} onClick={async () => {
          await setOverride(item.id, { customDue: sec, originalDue: original, reason, note: note || undefined, updatedAt: Date.now() });
          onClose();
        }}>{t("extend.save")}</Button>
        {item.originalDue !== undefined && <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={async () => { await setOverride(item.id, null); onClose(); }}>{t("extend.reset")}</Button>}
        <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={onClose}>{t("extend.cancel")}</Button>
      </div>
    </div>
  );
}

/** Dashboard card: what is due in the next two weeks, with reminders and calendar export. */
export function UpcomingCard() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const s = useSettings();
  // Re-read when Moodle data changes.
  const stamp = useLiveQuery(async () => `${await db.deadlines.count()}:${await db.assignments.count()}:${(await db.courses.toArray()).map((c) => c.lastSync).join()}:${JSON.stringify(await getKV(OVERRIDES_KEY, {}))}`, []);
  const [extending, setExtending] = useState<string | null>(null);
  const [all, setAll] = useState<DueItem[]>([]);
  const [msg, setMsg] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  useEffect(() => { void upcoming(14).then(setAll); }, [stamp]);
  // Filter by institution when more than one is connected (remembered on this device).
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const filter = useLiveQuery(() => getKV<string>("dash.upcomingFilter", "all"), []) ?? "all";
  const active = filter !== "all" && accounts.some((a) => a.id === filter) ? filter : "all";
  const items = active === "all" ? all : all.filter((i) => i.courseId.startsWith(`${active}:`));
  const accLabel = (a: Account) => accountLabel(a, lang);
  const nowSec = Date.now() / 1000;
  const prefix = t("remind.calPrefix");

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="flex-1 font-semibold">{t("dash.upcoming")}</h2>
        {s.enabled && notificationsSupported() && Notification.permission === "granted"
          ? <a href="#/settings" className="text-xs text-emerald-700" title={t("remind.settings")}><AppIcon n="bell" /> {t("remind.on")}</a>
          : <Button variant="subtle" className="!px-2 !py-1 text-xs" onClick={async () => {
              const r = await enable();
              setMsg(r === "granted" ? { tone: "info", text: t("remind.enabled") } : { tone: "error", text: r === "denied" ? t("remind.denied") : t("remind.unsupported") });
              if (r === "granted") await checkReminders((k, o) => t(k, o ?? {}) as string, lang);
            }}><AppIcon n="bell" /> {t("remind.turnOn")}</Button>}
      </div>
      {msg && <div className="mb-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {accounts.length > 1 && (
        <div className="-mt-1 mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("remind.filterLabel")}>
          {[{ id: "all", label: t("remind.allInstitutions") }, ...accounts.map((a) => ({ id: a.id, label: accLabel(a) }))].map((o) => {
            const n = o.id === "all" ? all.length : all.filter((i) => i.courseId.startsWith(`${o.id}:`)).length;
            return (
              <button key={o.id} onClick={() => setKV("dash.upcomingFilter", o.id)} aria-pressed={active === o.id}
                className={`rounded-full px-2.5 py-1 text-xs transition ${active === o.id ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                {o.label} <span className={active === o.id ? "text-white/80" : "text-slate-400"}>{n}</span>
              </button>
            );
          })}
        </div>
      )}
      {!items.length ? <p className="text-sm text-slate-500">{t("dash.noUpcoming")}</p> : (
        <>
          <ul className="space-y-1">
            {items.map((i) => {
              const left = i.due - nowSec;
              return (
                <li key={i.id} className="group flex flex-wrap items-start gap-1 rounded-lg p-2 hover:bg-slate-50">
                  <a href={i.url} className="min-w-0 flex-1">
                    <div className="text-sm font-medium"><AppIcon n={KIND_ICON[i.kind] ?? "pin"} /> {i.name}</div>
                    <div className="truncate text-xs text-slate-500">{i.courseName}</div>
                    <div className={`text-xs ${left < 86400 ? "font-semibold text-red-700" : left < 3 * 86400 ? "text-amber-700" : "text-slate-600"}`}>
                      <bdi>{formatDate(i.due * 1000, lang)}</bdi> · {timeLeftText(left, lang)}
                      {i.overrideReason && <span className="ms-1 whitespace-nowrap rounded-full bg-violet-100 px-1.5 text-violet-800">{t(`extend.tag.${i.overrideReason}`)}</span>}
                      {i.originalDue !== undefined && <div className="font-normal text-slate-400">{t("extend.original")}: <s><bdi>{formatDate(i.originalDue * 1000, lang)}</bdi></s></div>}
                    </div>
                  </a>
                  <button type="button" onClick={() => setExtending(extending === i.id ? null : i.id)} className="rounded p-1 text-xs text-slate-500 hover:bg-slate-200" title={t("extend.button")} aria-label={t("extend.button")} aria-expanded={extending === i.id}><AppIcon n="hourglass" /></button>
                  <a href={googleCalendarUrl(i, siteUrl(), prefix)} target="_blank" rel="noopener noreferrer" className="rounded p-1 text-xs text-slate-500 hover:bg-slate-200" title={t("remind.addGoogle")} aria-label={t("remind.addGoogle")}><AppIcon n="calendar" /></a>
                  {extending === i.id && <div className="basis-full"><ExtendDeadline item={i} onClose={() => setExtending(null)} /></div>}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 grid gap-1">
            <a href="#/settings" onClick={() => sessionStorage.setItem("havruta.scrollTo", "set-reminders")} className="rounded-lg bg-brand-50 px-3 py-2 text-center text-xs font-semibold text-brand-700 transition hover:bg-brand-100"><AppIcon n="calendar" /> {t("livecal.cta")}</a>
            <Button variant="ghost" className="w-full !py-1 text-xs" onClick={() => downloadIcs(buildIcs(items, s.offsets, siteUrl(), { prefix, moved: t("extend.original") }))}>
              <AppIcon n="download" /> {t("remind.exportAll")}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

/** Settings card: on/off, when to remind, test, export. */
export function ReminderSettings() {
  const { t, i18n } = useTranslation();
  const s = useSettings();
  const [msg, setMsg] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(null);
  const permission = notificationsSupported() ? Notification.permission : "unsupported";
  const badge = useLiveQuery(() => getKV<boolean>("settings.appBadge", true), [], true);

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="bell" /> {t("remind.settings")}</h2>
      <p className="text-sm text-slate-600">{t("remind.intro")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={s.enabled && permission === "granted"} onChange={async (e) => {
          setMsg(null);
          if (!e.target.checked) { await setKV("reminders.enabled", false); return; }
          const r = await enable();
          if (r !== "granted") setMsg({ tone: "error", text: r === "denied" ? t("remind.denied") : t("remind.unsupported") });
          else await checkReminders((k, o) => t(k, o ?? {}) as string, i18n.language);
        }} />
        {t("remind.toggle")}
      </label>
      {badgeSupported() && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={badge} onChange={async (e) => { await setKV("settings.appBadge", e.target.checked); void updateBadge(); }} />
          {t("remind.badge")}
        </label>
      )}
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t("remind.when")}</legend>
        <div className="flex flex-wrap gap-3">
          {OFFSET_CHOICES.map((h) => (
            <label key={h} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={s.offsets.includes(h)} onChange={(e) => setKV("reminders.offsets", e.target.checked ? [...s.offsets, h].sort((a, b) => b - a) : s.offsets.filter((x) => x !== h))} />
              {t(`remind.offset.${h}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button variant="subtle" disabled={permission !== "granted"} onClick={async () => {
          const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
          const opts = { body: t("remind.testBody"), icon: "./favicon.svg", data: { url: "#/" } };
          if (reg) await reg.showNotification(t("remind.testTitle"), opts); else new Notification(t("remind.testTitle"), opts);
        }}>{t("remind.test")}</Button>
        <Button variant="subtle" onClick={async () => {
          const items = await upcoming(120);
          if (!items.length) { setMsg({ tone: "info", text: t("remind.nothingToExport") }); return; }
          downloadIcs(buildIcs(items, s.offsets, siteUrl(), { prefix: t("remind.calPrefix") }));
          setMsg({ tone: "success", text: t("remind.exported", { count: items.length }) });
        }}><AppIcon n="download" /> {t("remind.exportAll")}</Button>
        <Button variant="ghost" onClick={async () => { const n = await checkReminders((k, o) => t(k, o ?? {}) as string, i18n.language); setMsg({ tone: "info", text: t("remind.checked", { count: n }) }); }}>{t("remind.checkNow")}</Button>
      </div>
      <Alert tone="info">{t("remind.closedNote")}</Alert>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </Card>
  );
}
