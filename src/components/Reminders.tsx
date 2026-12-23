import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import {
  DEFAULT_OFFSETS, OFFSET_CHOICES, buildIcs, checkReminders, downloadIcs, notificationsSupported,
  reminderSettings, setOverride, siteUrl, upcoming, OVERRIDES_KEY, type DueItem, type OverrideReason,
} from "../reminders";
import { Alert, Button, Card, formatDate } from "./ui";
import { badgeSupported, updateBadge } from "../pwa/badge";
import { AppIcon } from "./ui/AppIcons";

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

/** Shown only with an extension that can do it: reminders while Havruta is closed, as long as the browser is open. */
function WhileClosed() {
  const { t } = useTranslation();
  const [can, setCan] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = useLiveQuery(() => getKV<boolean>("remind.ext", false), []) ?? false;
  useEffect(() => { void import("../reminders/viaExtension").then((m) => m.extensionReminds()).then(setCan).catch(() => {}); }, []);
  if (!can) return null;
  return (
    <div data-remind-ext>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={on} disabled={busy} onChange={async (e) => {
          const want = e.target.checked, m = await import("../reminders/viaExtension");
          if (!want) { await m.turnOff(); return; }
          setBusy(true);
          try { await m.turnOn(); } finally { setBusy(false); }
        }} />
        {t("remind.ext")}
      </label>
      <p className="mt-1 text-xs text-slate-500">{t("remind.extNote")}</p>
    </div>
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
      <WhileClosed />
      <Alert tone="info">{t("remind.closedNote")}</Alert>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </Card>
  );
}
