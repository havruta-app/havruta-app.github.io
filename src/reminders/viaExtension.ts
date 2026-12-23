/** Notifications while Havruta is closed, with the extension on a computer: reminders, new grades, and the student's phone. */
import { db, getKV, setKV } from "../db/db";
import { detectExtension, extensionOutdated, extensionVersion } from "../moodle/extension";
import { isDemo } from "../demo/mode";
import type { DueItem } from ".";
import type { PhoneAddress } from "./phonePush";

export const EXT_ON = "remind.ext"; // these three: this device only
export const WATCH_ON = "remind.watch";
export const PHONE_ON = "remind.phone";
export const extensionReminds = async () => !isDemo() && (await detectExtension()) && !extensionOutdated(extensionVersion(), "0.10.0");

export interface ExtReminder { id: string; at: number; due: number; title: string; body: string; route: string }
type T = (k: string, o?: Record<string, unknown>) => string;
export function reminderList(items: DueItem[], offsets: number[], t: T, left: (sec: number) => string, now: number): ExtReminder[] {
  return items.flatMap((x) => (x.personal?.remindMin ? [x.personal.remindMin / 60] : offsets).map((h) => ({
    id: x.id, at: x.due * 1000 - h * 3600_000, due: x.due * 1000, title: t("remind.title", { name: x.name }),
    body: t("remind.body", { course: x.courseName, when: left(h * 3600) }), route: x.url,
  }))).filter((r) => r.at > now).sort((a, b) => a.at - b.at).slice(0, 200);
}
/** The coming reminders in the app's language, for whoever shows them while Havruta is closed. */
export async function comingReminders(now = Date.now()) {
  const [{ reminderSettings, timeLeftText, upcoming }, { default: i18n }] = await Promise.all([import("."), import("i18next")]);
  const s = await reminderSettings(), due = await upcoming(30, now);
  return {
    items: reminderList(due, s.offsets, (k, o) => i18n.t(k, o ?? {}) as string, (sec) => timeLeftText(sec, i18n.language), now),
    next: due.filter((x) => !x.personal?.done).slice(0, 30).map((x) => ({ due: x.due * 1000, title: x.name, body: x.courseName, route: x.url })),
  };
}

interface Reply { watching?: boolean; ok?: boolean; error?: string; phone?: string }
export interface ExtStatus { remind: boolean; watch: boolean; watching: boolean; checkedAt: number; phone: boolean }
function ask(body: Record<string, unknown>, ms = 5000): Promise<Reply> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const end = (r: Reply) => { clearTimeout(timer); window.removeEventListener("message", on); resolve(r); };
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:reminders-result" && e.data.requestId === requestId) end(e.data); };
    const timer = setTimeout(() => end({ error: "TIMEOUT" }), ms);
    window.addEventListener("message", on);
    window.postMessage({ type: "havruta:reminders", requestId, ...body }, location.origin);
  });
}
/** The answer given on the extension's own approval page. */
const answer = <K extends "reminders" | "phone">(key: K) => new Promise<unknown>((resolve) => {
  const on = (e: MessageEvent) => { if (e.source === window && e.data?.type === "havruta:session-event" && e.data[key] !== undefined) { window.removeEventListener("message", on); resolve(e.data[key]); } };
  window.addEventListener("message", on);
});
export const extStatus = async () => (await ask({ what: "status" })) as unknown as ExtStatus;

/** What the background check needs: this semester's courses the student takes. Moodle sites without a key can't be checked. */
export async function watchData() {
  const [{ vault }, { semesterFromStart }, { courseName, isHidden }, { default: i18n }] = await Promise.all([import("../crypto/vault"), import("../crypto/hash"), import("../courses/prefs"), import("i18next")]);
  const sec = Math.floor(Date.now() / 1000), current = [semesterFromStart(sec), semesterFromStart(sec - 45 * 86400)];
  const sites = [];
  if (vault.isUnlocked() && !(await getKV("settings.proxyUrl", ""))) for (const a of await db.accounts.toArray()) {
    const token = a.authMode || a.status === "expired" ? null : await vault.get(a.tokenRef);
    if (!token) continue;
    const rank = (s?: string) => (s && current.includes(s) ? 0 : !s || s === "unknown" ? 1 : 2);
    const courses = (await db.courses.where("accountId").equals(a.id).toArray()).filter((c) => c.role !== "staff" && !isHidden(c.id) && rank(c.semester) < 2)
      .sort((x, y) => rank(x.semester) - rank(y.semester)).slice(0, 15);
    if (courses.length) sites.push({ site: a.siteUrl, token, userId: a.userId, courses: courses.map((c) => ({ id: c.moodleId, name: courseName(c), route: `#/course/${encodeURIComponent(c.id)}` })) });
  }
  const t = (k: string) => i18n.t(`remind.watchText.${k}`, { n: "{n}" }) as string;
  return { sites, texts: Object.fromEntries(["grade", "assign", "many", "manyBody", "expired", "expiredBody"].map((k) => [k, t(k)])) };
}

let last = "", lastWatch = "", watchAt = 0;
/** Hand over what changed. The key for the background check is repeated now and then, since the extension only remembers it. */
export async function handOver(force = false): Promise<boolean> {
  const [remind, watch] = [await getKV(EXT_ON, false), await getKV(WATCH_ON, false)];
  if (!(remind || watch) || !(await extensionReminds())) return false;
  let ok = true;
  if (remind) {
    const list = await comingReminders(), key = JSON.stringify(list);
    if (key !== last || force) {
      const r = await ask({ what: "remind", ...list });
      if (r.ok) last = key; else { ok = false; if (r.error === "NEEDS_PERMISSION") await setKV(EXT_ON, false); } // taken back in the browser's settings
    }
  }
  if (watch) {
    const data = await watchData(), key = JSON.stringify(data);
    if (key !== lastWatch || force || Date.now() - watchAt > 10 * 60_000) {
      const r = await ask({ what: "watch", data });
      if (r.ok) { lastWatch = key; watchAt = Date.now(); } else { ok = false; if (r.error === "NEEDS_PERMISSION") await setKV(WATCH_ON, false); }
    }
  }
  return ok;
}

/** Turning on opens the extension's own approval page the first time; resolves with the answer given there. */
export async function turnOn(what: "remind" | "watch" = "remind"): Promise<boolean> {
  const said = answer("reminders"), r = await ask({ what, ask: true });
  const yes = r.ok || (r.error === "NEEDS_PERMISSION" && (await said) === true);
  if (yes) { await setKV(what === "watch" ? WATCH_ON : EXT_ON, true); await handOver(true); }
  return yes;
}
export async function turnOff(what: "remind" | "watch" = "remind") {
  if (what === "watch") lastWatch = ""; else last = "";
  await setKV(what === "watch" ? WATCH_ON : EXT_ON, false);
  await ask({ what, off: true });
}

/** Havruta just saw a new grade: the extension checks now and tells the computer and the phone. False when it can't, or doesn't check one of these courses. */
export async function watchTells(courseIds: string[]): Promise<boolean> {
  if (!(await getKV(WATCH_ON, false)) || !(await extensionReminds())) return false;
  const covered = new Set((await watchData()).sites.flatMap((x) => x.courses.map((c) => c.route)));
  if (!courseIds.every((id) => covered.has(`#/course/${encodeURIComponent(id)}`))) return false;
  const s = await extStatus();
  return !!s.watching && !!(await ask({ what: "watch", now: true })).ok;
}

const hello = async (k: "hello" | "test") => { const { default: i18n } = await import("i18next"); return { title: i18n.t(`push.${k}Title`) as string, body: i18n.t(`push.${k}Body`) as string, url: "#/" }; };
/** "ok" once the phone's push service took the first notification. */
export async function connectPhone(phone: PhoneAddress): Promise<string> {
  const said = answer("phone"), r = await ask({ what: "phone", phone, hello: await hello("hello") }, 20_000);
  const got = String(r.error === "NEEDS_PERMISSION" ? await said : r.phone ?? r.error ?? "failed");
  if (got === "ok") await setKV(PHONE_ON, true);
  return got;
}
export async function testPhone(): Promise<string> {
  const r = await ask({ what: "phone", test: await hello("test") }, 20_000);
  if (r.phone === "gone" || r.phone === "none") await setKV(PHONE_ON, false);
  return r.phone ?? "failed";
}
export async function dropPhone() { await setKV(PHONE_ON, false); await ask({ what: "phone", off: true }); }
