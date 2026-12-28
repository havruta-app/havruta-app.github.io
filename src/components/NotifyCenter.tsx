/** Settings: what can notify on this device, also while Havruta is closed, and a switch for each. */
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { checkReminders, enable, reminderSettings } from "../reminders";
import { isDemo } from "../demo/mode";
import { browserFamily, storeFor } from "../moodle/extensionLinks";
import type { ExtStatus } from "../reminders/viaExtension";
import { Alert, Button, Card, Input, formatDate } from "./ui";
import { AppIcon, type IconName } from "./ui/AppIcons";
import { toast } from "./fx";
import { useHold } from "./settle";

const PhoneCalendarDialog = lazy(() => import("./PhoneCalendarDialog"));
type State = "on" | "off" | "act";

function Row({ id, icon, state, children, action }: { id: string; icon: IconName; state: State; children?: ReactNode; action?: ReactNode }) {
  const { t } = useTranslation();
  const tone = state === "on" ? "bg-emerald-50 text-emerald-800" : state === "act" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600";
  return (
    <li data-notify={id} data-state={state} className="flex flex-wrap items-center gap-2 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-semibold text-slate-800"><AppIcon n={icon} /> {t(`notify.${id}.title`)} <span className={`ms-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{t(`notify.state.${state}`)}</span></p>
        <div className="text-xs text-slate-600">{children}</div>
      </div>
      {action}
    </li>
  );
}

export default function NotifyCenter() {
  const { t, i18n } = useTranslation();
  const computer = browserFamily() !== "other", store = storeFor(browserFamily());
  const kv = useLiveQuery(async () => ({
    open: (await reminderSettings()).enabled && typeof Notification !== "undefined" && Notification.permission === "granted",
    remind: await getKV("remind.ext", false), watch: await getKV("remind.watch", false), phone: await getKV("remind.phone", false), last: await getKV("gcal.lastSync", 0), since: await getKV("push.since", 0),
  }), []);
  const [ext, setExt] = useState<ExtStatus | "none" | null>(null);
  const [cal, setCal] = useState({ last: 0, changed: 0 });
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { void import("../calendar/gcal").then((m) => m.calendarState()).then(setCal).catch(() => {}); }, [kv?.last]);
  useEffect(() => {
    if (!computer) return;
    void import("../reminders/viaExtension").then(async (m) => setExt((await m.extensionReminds()) ? await m.extStatus() : "none")).catch(() => setExt("none"));
  }, [computer, kv?.remind, kv?.watch, kv?.phone]);
  if (!kv) return null;

  const flip = (what: "remind" | "watch", on: boolean) => async () => {
    setBusy(what); setMsg("");
    try {
      const m = await import("../reminders/viaExtension");
      if (on) { if (!(await m.turnOn(what))) setMsg(t("notify.refused")); } else await m.turnOff(what);
    } finally { setBusy(""); }
  };
  /** While Havruta is open: the browser's own notifications. */
  const here = async (on: boolean) => {
    setMsg(""); if (!on) { await setKV("reminders.enabled", false); return; }
    const r = await enable(); if (r !== "granted") setMsg(t(r === "denied" ? "remind.denied" : "remind.unsupported")); else await checkReminders((k, o) => t(k, o ?? {}) as string, i18n.language);
  };
  const toggle = (what: "remind" | "watch") => ext !== "none" && ext && (
    <Button variant="subtle" disabled={!!busy} onClick={flip(what, !kv[what])}>{t(kv[what] ? "notify.turnOff" : "notify.turnOn")}</Button>
  );
  const needs = ext === "none" && <p className="mt-1 text-slate-500"><AppIcon n="puzzle" /> {t("notify.needsExt")}</p>;
  return (
    <Card className="space-y-2" >
      <h2 className="font-semibold"><AppIcon n="bell" /> {t("notify.title")}</h2>
      <p className="text-sm text-slate-600">{t("notify.intro")}</p>
      {isDemo() && <Alert tone="info">{t("notify.demo")}</Alert>}
      <ul className="divide-y divide-slate-100">
        <Row id="open" icon="bell" state={kv.open ? "on" : "off"} action={<Button variant="subtle" disabled={!!busy} onClick={() => void here(!kv.open)}>{t(kv.open ? "notify.turnOff" : "notify.turnOn")}</Button>}>{t("notify.open.body")}</Row>
        <Row id="calendar" icon="calendar" state={!cal.last ? "off" : cal.changed ? "act" : "on"}
          action={<Button variant="subtle" onClick={() => setDialog(true)}>{t(cal.last ? "notify.update" : "notify.connect")}</Button>}>
          {t("notify.calendar.body")}
          {cal.last > 0 && <p className="mt-1">{cal.changed ? t("notify.calendar.behind", { count: cal.changed }) : t("notify.calendar.fresh", { date: formatDate(cal.last, i18n.language) })}</p>}
        </Row>
        {computer ? <>
          <Row id="remind" icon="clock" state={kv.remind ? "on" : "off"} action={toggle("remind")}>{t("notify.remind.body")}{needs}
            {needs && store && <a href={store.url} target="_blank" rel="noopener noreferrer" className="act mt-1">{t(`extGuide.install.${store.id}`)}</a>}
          </Row>
          <Row id="watch" icon="search" state={kv.watch ? "on" : "off"} action={toggle("watch")}>
            {t("notify.watch.body")}{needs}
            {kv.watch && ext && ext !== "none" && <p className="mt-1">{ext.checkedAt ? t("notify.watch.checked", { date: formatDate(ext.checkedAt, i18n.language) }) : t(ext.watching ? "notify.watch.soon" : "notify.watch.nothing")}</p>}
          </Row>
          <PhoneOnComputer on={kv.phone} can={!!ext && ext !== "none"} watch={kv.watch}>{needs}</PhoneOnComputer>
        </> : <ComputerOnPhone since={kv.since} />}
      </ul>
      {msg && <Alert tone="error">{msg}</Alert>}
      {dialog && <Suspense fallback={null}><PhoneCalendarDialog onClose={() => setDialog(false)} /></Suspense>}
    </Card>
  );
}

/** On the computer: type the code the phone shows. */
function PhoneOnComputer({ on, can, watch, children }: { on: boolean; can: boolean; watch: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function connect(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    const [p, x] = await Promise.all([import("../reminders/phonePush"), import("../reminders/viaExtension")]);
    const clean = p.readCode(code);
    if (!clean) return setErr(t("push.err.code"));
    setBusy(true);
    try {
      const r = await x.connectPhone(await p.fetchAddress(clean));
      if (r === "ok") { setOpen(false); setCode(""); toast(t("push.connected"), 6000); } else setErr(t(r === "cancelled" ? "notify.refused" : r === "gone" ? "push.err.gone" : "push.err.send"));
    } catch (e) { setErr(t((e as Error).message === "NOT_FOUND" ? "push.err.notFound" : "push.err.relays")); }
    finally { setBusy(false); }
  }
  const test = async () => { setBusy(true); const r = await (await import("../reminders/viaExtension")).testPhone(); setBusy(false); toast(t(r === "ok" ? "push.sent" : r === "failed" ? "push.err.send" : "push.err.gone"), 5000); };
  return (
    <Row id="phone" icon="phone" state={on ? (watch ? "on" : "act") : "off"} action={can && (on
      ? <span className="flex gap-1"><Button variant="subtle" disabled={busy} onClick={() => void test()}>{t("push.test")}</Button><Button variant="ghost" disabled={busy} onClick={async () => (await import("../reminders/viaExtension")).dropPhone()}>{t("notify.disconnect")}</Button></span>
      : !open && <Button variant="subtle" onClick={() => setOpen(true)}>{t("notify.connect")}</Button>)}>
      {t("notify.phone.body")}{children}
      {on && !watch && <p className="mt-1 text-amber-800">{t("notify.phone.needsWatch")}</p>}
      {open && !on && (
        <form onSubmit={connect} className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3">
          <p>{t("push.typeCode")}</p>
          <div className="flex flex-wrap gap-2">
            <Input dir="ltr" autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} aria-label={t("push.codeLabel")} placeholder="XXXX-XXXX-XXXX" className="min-w-0 max-w-48 flex-1 font-mono uppercase" />
            <Button disabled={busy}>{busy ? t("push.connecting") : t("notify.connect")}</Button>
          </div>
          {err && <Alert tone="error">{err}</Alert>}
        </form>
      )}
    </Row>
  );
}

/** On the phone: allow notifications and show a code for the computer. */
function ComputerOnPhone({ since }: { since: number }) {
  const { t } = useTranslation();
  const [can, setCan] = useState<"ok" | "ios" | "no">("ok");
  const [on, setOn] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { void import("../reminders/phonePush").then(async (p) => { setCan(p.phoneCan()); setOn(await p.phoneConnected()); }).catch(() => {}); }, [since]);
  async function start() {
    setErr(""); setBusy(true);
    try {
      const p = await import("../reminders/phonePush"), a = await p.makeAddress(), c = p.newCode();
      await p.leaveAddress(a, c);
      await setKV("push.since", Date.now()); setCode(p.showCode(c));
    } catch (e) { const m = (e as Error).message; setErr(t(m === "DENIED" ? "remind.denied" : m === "RELAYS" ? "push.err.relays" : "push.err.phone")); }
    finally { setBusy(false); }
  }
  const off = async () => { await (await import("../reminders/phonePush")).phoneOff(); setCode(""); };
  return (
    <Row id="computer" icon="phone" state={on ? "on" : "off"} action={can === "ok" && !isDemo() && (
      <span className="flex gap-1"><Button variant="subtle" disabled={busy} onClick={() => void start()}>{busy ? t("push.connecting") : t(on ? "push.again" : "notify.connect")}</Button>{on && <Button variant="ghost" onClick={() => void off()}>{t("notify.disconnect")}</Button>}</span>)}>
      {t("notify.computer.body")}
      {can !== "ok" && <p className="mt-1 text-amber-800">{t(can === "ios" ? "push.iosHome" : "push.cant")}</p>}
      {on && !code && <p className="mt-1">{t("notify.computer.silent")}</p>}
      {code && (
        <div className="mt-2 space-y-1 rounded-xl bg-slate-50 p-3">
          <p>{t("push.showCode")}</p>
          <p dir="ltr" data-push-code className="text-center font-mono text-xl font-bold text-brand-700">{code}</p>
          <p className="text-slate-500">{t("push.codeLife")}</p>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </Row>
  );
}

/** On the main screen, only for those who already use it: the Google calendar rings by an old list. */
export function CalendarNudge() {
  const { t } = useTranslation();
  const [n, setN] = useState(0), [asked, setAsked] = useState(false);
  const [dialog, setDialog] = useState(false);
  useHold(!asked);
  useEffect(() => { void (async () => {
    if (isDemo() || (await getKV("gcal.nudgeUntil", 0)) > Date.now()) return;
    const s = await (await import("../calendar/gcal")).calendarState();
    if (s.last) setN(s.changed);
  })().catch(() => {}).then(() => setAsked(true)); }, []);
  if (!n) return null;
  return (
    <div data-calendar-nudge className="flex animate-fade-up flex-wrap items-center gap-3 card rounded-2xl bg-white p-4 shadow-sm">
      <span className="text-2xl" aria-hidden><AppIcon n="calendar" /></span>
      <p className="min-w-0 flex-1 basis-48 text-sm text-slate-700">{t("notify.calendar.nudge", { count: n })}</p>
      <Button onClick={() => setDialog(true)}>{t("notify.update")}</Button>
      <button type="button" className="min-h-11 text-xs text-slate-500 hover:underline" onClick={() => { setN(0); void setKV("gcal.nudgeUntil", Date.now() + 2 * 86_400_000); }}>{t("pwa.later")}</button>
      {dialog && <Suspense fallback={null}><PhoneCalendarDialog onClose={() => { setDialog(false); void import("../calendar/gcal").then((m) => m.calendarState()).then((s) => setN(s.changed)); }} /></Suspense>}
    </div>
  );
}
