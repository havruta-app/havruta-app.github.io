/**
 * Deadline reminders, without a server:
 *  - while Havruta is open (tab or installed app), it shows system notifications at the chosen times;
 *  - for reminders that fire even when Havruta is closed, deadlines export to the user's own calendar
 *    (.ics with alarms, or a Google Calendar link), which does the reminding.
 */
import type { PlannerItem } from "../db/db";
import { courseName, isHidden } from "../courses/prefs";
import { isDone } from "../moodle/submission";
import { db, getKV, setKV, type Assignment, type Course, type Deadline } from "../db/db";
import { vault } from "../crypto/vault";

export interface DueItem {
  id: string;
  courseId: string;
  courseName: string;
  name: string;
  due: number; // unix seconds
  kind: string; // assign, quiz, forum…
  url: string; // in-app route
  /** Moodle's own date, when a personal extension moved this item (unix seconds). */
  originalDue?: number;
  overrideReason?: OverrideReason;
  /** Something you added yourself (homework, task, meeting, exam): its planner item. */
  personal?: { id: string; kind: NonNullable<PlannerItem["kind"]>; end?: number; allDay?: boolean; done: boolean; remindMin?: number };
}

export type OverrideReason = "miluim" | "medical" | "extension" | "personal";
/** A personal deadline change. Kept on the device and sealed in backups; never posted anywhere. */
export interface DueOverride { customDue: number; originalDue: number; reason: OverrideReason; note?: string; updatedAt: number }
export const OVERRIDES_KEY = "private.dueOverrides";

/** How many days ahead Moodle's calendar is read (moodle/sync.ts). */
export const CALENDAR_DAYS = 120;
/** Personal dates that were taken back, and when: so another device's copy does not bring them back. */
export const OVERRIDES_GONE = "private.dueOverridesGone";
export async function getOverrides() { return getKV<Record<string, DueOverride>>(OVERRIDES_KEY, {}); }
export async function setOverride(id: string, o: DueOverride | null) {
  await db.transaction("rw", db.kv, async () => {
    const all = { ...(await getOverrides()) };
    if (o) all[id] = o; else delete all[id];
    await setKV(OVERRIDES_KEY, all);
    if (!o) await setKV(OVERRIDES_GONE, { ...(await getKV<Record<string, number>>(OVERRIDES_GONE, {})), [id]: Date.now() });
  });
}

/** effectiveDue = personal date ?? Moodle's date. Every list, reminder and export goes through here. */
export function applyOverrides(items: DueItem[], overrides: Record<string, DueOverride>, from = -Infinity, to = Infinity): DueItem[] {
  return items
    .map((it) => {
      const o = overrides[it.id];
      return o ? { ...it, due: o.customDue, originalDue: it.due, overrideReason: o.reason } : it;
    })
    .filter((it) => it.due >= from && it.due <= to)
    .sort((a, b) => a.due - b.due);
}

export const OFFSET_CHOICES = [168, 72, 24, 6, 1] as const; // hours before the deadline
export const DEFAULT_OFFSETS = [72, 24, 6];

export async function reminderSettings() {
  return {
    enabled: await getKV<boolean>("reminders.enabled", false),
    offsets: await getKV<number[]>("reminders.offsets", DEFAULT_OFFSETS),
  };
}

/**
 * One list from assignments and calendar events, without duplicates, skipping what needs no reminder:
 * submitted assignments, and courses the user teaches.
 */
export { decodeEntities } from "../util/text";
import { decodeEntities } from "../util/text";
import { track } from "../usageLazy";

const cmidFromUrl = (url?: string) => /\/mod\/assign\/view\.php\?(?:.*&)?id=(\d+)/.exec(url ?? "")?.[1];

/**
 * One list from assignments and calendar events, without duplicates, skipping what needs no reminder:
 * submitted assignments, and courses the user teaches.
 * A calendar event of an assignment ("X is due") is matched to the assignment by its id, its activity link (cmid)
 * or its due time in the same course, so each assignment shows once, by its own name.
 */
export function mergeDeadlines(assignments: Assignment[], events: Deadline[], courses: Course[], fromSec: number, toSec: number, calendarWorks = false, /** How far ahead the calendar was read (unix seconds). */ calendarUntil = Infinity): DueItem[] {
  const course = new Map(courses.map((c) => [c.id, c]));
  const teaching = (id: string) => course.get(id)?.role === "staff" || isHidden(id); // hidden courses stay out of reminders too
  const route = (courseId: string, tab = "") => `#/course/${encodeURIComponent(courseId)}${tab ? `?tab=${tab}` : ""}`;
  // Every assignment, shown or not (submitted ones too), so its calendar event is recognised and dropped.
  const known = new Set<string>();
  for (const a of assignments) {
    known.add(`id:${a.courseId}:${a.assignId}`);
    if (a.cmid) known.add(`cm:${a.courseId}:${a.cmid}`);
    if (a.duedate) known.add(`due:${a.courseId}:${a.duedate}`);
  }
  // Moodle's calendar lists an assignment only while it still needs the student (it drops out once submitted).
  // When the calendar works, an assignment with no event of its own is treated as done.
  const stillOpen = new Set<string>();
  for (const e of events) {
    const cm = cmidFromUrl(e.url);
    if (e.instance) stillOpen.add(`id:${e.courseId}:${Number(e.instance)}`);
    if (cm) stillOpen.add(`cm:${e.courseId}:${cm}`);
    stillOpen.add(`due:${e.courseId}:${e.due}`);
  }
  const hasEvent = (a: Assignment) => stillOpen.has(`id:${a.courseId}:${a.assignId}`) || (!!a.cmid && stillOpen.has(`cm:${a.courseId}:${a.cmid}`)) || stillOpen.has(`due:${a.courseId}:${a.duedate}`);
  const out: DueItem[] = [];
  for (const a of assignments) {
    if (!a.duedate || a.duedate < fromSec || a.duedate > toSec || teaching(a.courseId)) continue;
    if (isDone(a.submissionStatus)) continue;
    if (calendarWorks && a.duedate <= calendarUntil && !hasEvent(a)) continue;
    out.push({ id: a.id, courseId: a.courseId, courseName: courseName(course.get(a.courseId)), name: decodeEntities(a.name), due: a.duedate, kind: "assign", url: route(a.courseId, "assignments") });
  }
  const seenEvents = new Set<string>();
  for (const e of events) {
    if (e.due < fromSec || e.due > toSec || teaching(e.courseId)) continue;
    const isAssign = e.modulename === "assign" || !!cmidFromUrl(e.url);
    if (isAssign) {
      const cm = cmidFromUrl(e.url);
      if ((e.instance && known.has(`id:${e.courseId}:${Number(e.instance)}`)) || (cm && known.has(`cm:${e.courseId}:${cm}`)) || known.has(`due:${e.courseId}:${e.due}`)) continue;
    }
    const name = decodeEntities(e.name);
    const dupKey = `${e.courseId}:${e.due}:${name}`;
    if (seenEvents.has(dupKey)) continue;
    seenEvents.add(dupKey);
    out.push({ id: e.id, courseId: e.courseId, courseName: courseName(course.get(e.courseId)), name, due: e.due, kind: e.modulename ?? "other", url: route(e.courseId, isAssign ? "assignments" : "") });
  }
  return out.sort((a, b) => a.due - b.due);
}

/** Courses from earlier years whose deadlines the student wants to see anyway. */
export const KEEP_OLD = "due.keepOld";
/** Old Moodle courses sometimes get their dates moved to this year. A deadline after the course's own academic year isn't yours. */
export function afterItsYear(semester: string | undefined, dueSec: number): boolean {
  const m = /^(\d{4})[abs]$/i.exec(semester ?? "");
  return !!m && dueSec * 1000 >= new Date(Number(m[1]) + 1, 9, 10).getTime(); // 10 October: after summer semester and its exams
}

export const plannerDueId = (id: string) => `plan:${id}`;

export async function upcoming(days = 14, now = Date.now()): Promise<DueItem[]> {
  const from = Math.floor(now / 1000);
  return dueBetween(from, from + days * 86400);
}

/** Deadlines between two times (unix seconds). Finished personal items only when asked (the calendar shows them with ✓). */
export async function dueBetween(from: number, to: number, includeDone = false, opts: { past?: boolean; /** Also things of several days that began earlier (calendars). */ spans?: boolean; /** Only the ones left out because their course is from an earlier year. */ old?: boolean } = {}): Promise<DueItem[]> {
  // Read a window wide enough to catch items whose personal date moved them into [from, to].
  const overrides = await getOverrides();
  let qFrom = from, qTo = to;
  for (const o of Object.values(overrides)) if (o.customDue >= from && o.customDue <= to) { qFrom = Math.min(qFrom, o.originalDue); qTo = Math.max(qTo, o.originalDue); }
  const [assignments, allEvents, courses] = await Promise.all([
    db.assignments.where("duedate").between(qFrom, qTo, true, true).toArray(),
    db.deadlines.where("due").between(qFrom, qTo, true, true).toArray(),
    db.courses.toArray(),
  ]);
  // Quizzes that passed are kept for the reserve-duty dossier only (`past`).
  const events = opts.past ? allEvents : allEvents.filter((e) => e.due >= Date.now() / 1000 - 2 * 86400);
  // Trust the calendar only when every account's last sync read it successfully.
  const accounts = await db.accounts.toArray();
  // It covers yesterday on, so for older deadlines (`past`) only the submission status can tell.
  const calendarWorks = !opts.past && accounts.length > 0 && accounts.every((a) => !!a.lastSyncOk && !a.partial?.includes("calendar"));
  // Beyond what the last read covered, an assignment without a calendar event says nothing.
  const calendarUntil = Math.min(...accounts.map((a) => (a.lastSyncOk ?? 0) / 1000)) + (CALENDAR_DAYS - 1) * 86400;
  const semester = new Map(courses.map((c) => [c.id, c.semester])), keep = new Set(await getKV<string[]>(KEEP_OLD, []));
  const all = mergeDeadlines(assignments, events, courses, qFrom, qTo, calendarWorks, calendarUntil);
  if (opts.old) return all.filter((x) => afterItsYear(semester.get(x.courseId), x.due) && !overrides[x.id]);
  const fromMoodle = all.filter((x) => keep.has(x.courseId) || overrides[x.id] || !afterItsYear(semester.get(x.courseId), x.due));
  // Assignments Moodle does not know about (typed in the planner) count like any other deadline.
  const name = new Map(courses.map((c) => [c.id, courseName(c)]));
  const item = (p: PlannerItem): DueItem => ({
      id: plannerDueId(p.id), courseId: p.courseId ?? "", courseName: name.get(p.courseId ?? "") ?? "", name: p.title, due: p.due,
      kind: p.kind && p.kind !== "homework" ? `personal-${p.kind}` : "external", url: `#/calendar?item=${encodeURIComponent(p.id)}`,
      personal: { id: p.id, kind: p.kind ?? "homework", end: p.endAt, allDay: p.allDay, done: p.status === "done", remindMin: p.remindMin },
    });
  const external = (await db.plannerItems.where("due").between(qFrom, qTo, true, true).toArray())
    .filter((p) => !p.deleted && (includeDone || p.status !== "done"))
    .map(item);
  const list = applyOverrides([...fromMoodle, ...external].sort((a, b) => a.due - b.due), overrides, from, to);
  if (!opts.spans) return list;
  const running = await db.plannerItems.where("due").between(from - 62 * 86400, from, true, false).filter((p) => !p.deleted && !!p.allDay && (p.endAt ?? 0) >= from).toArray();
  return [...running.map(item), ...list];
}

/** The days an item is on: one, or all of an all-day item that has a last day. */
export function onDay(x: DueItem, day: Date): boolean {
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() / 1000, next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() / 1000;
  return x.due < next && (x.due >= from || (!!x.personal?.allDay && (x.personal.end ?? 0) >= from));
}

/**
 * Which reminder is due now for this item: the closest passed offset that was not sent yet.
 * Reminders missed while the app was closed collapse into one, so opening the app never floods.
 */
export function dueReminder(item: DueItem, offsets: number[], nowSec: number, sent: Set<number>): { offset: number; markSent: number[] } | null {
  if (item.due <= nowSec) return null;
  const passed = offsets.filter((h) => nowSec >= item.due - h * 3600).sort((a, b) => a - b);
  if (!passed.length || sent.has(passed[0])) return null;
  return { offset: passed[0], markSent: passed.filter((h) => !sent.has(h)) };
}

export function notificationsSupported() { return typeof Notification !== "undefined"; }

/** Show a system notification if the user allowed notifications in Havruta. */
export async function notifyIfAllowed(title: string, body: string, tag: string, url: string) {
  const s = await reminderSettings();
  if (!s.enabled || !notificationsSupported() || Notification.permission !== "granted") return false;
  await show(title, body, tag, url);
  return true;
}

async function show(title: string, body: string, tag: string, url: string) {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const opts: NotificationOptions = { body, tag, icon: "./favicon.svg", badge: "./favicon.svg", data: { url } };
  if (reg) await reg.showNotification(title, opts);
  else new Notification(title, opts);
}

export function timeLeftText(secondsLeft: number, lang: string) {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (secondsLeft < 3600) return rtf.format(Math.max(1, Math.round(secondsLeft / 60)), "minute");
  if (secondsLeft < 2 * 86400) return rtf.format(Math.round(secondsLeft / 3600), "hour");
  return rtf.format(Math.round(secondsLeft / 86400), "day");
}

/** Run one pass: show any reminder that is due. Returns how many were shown. */
export async function checkReminders(t: (k: string, o?: Record<string, unknown>) => string, lang: string, now = Date.now()): Promise<number> {
  const s = await reminderSettings();
  if (!s.enabled || !notificationsSupported() || Notification.permission !== "granted" || !s.offsets.length) return 0;
  // The extension shows them, also while Havruta is open, so nothing comes twice.
  if (await getKV("remind.ext", false) && await (await import("./viaExtension")).extensionReminds()) return 0;
  const nowSec = Math.floor(now / 1000);
  const items = await upcoming(Math.max(...s.offsets) / 24 + 1, now);
  let shown = 0;
  for (const item of items) {
    const key = `remind.sent.${item.id}.${item.due}`; // a moved deadline reminds again
    const sent = new Set(await getKV<number[]>(key, []));
    const r = dueReminder(item, item.personal?.remindMin ? [item.personal.remindMin / 60] : s.offsets, nowSec, sent);
    if (!r) continue;
    await setKV(key, [...sent, ...r.markSent]);
    await show(
      t("remind.title", { name: item.name }),
      t("remind.body", { course: item.courseName, when: timeLeftText(item.due - nowSec, lang) }),
      `havruta-${item.id}`,
      item.url,
    );
    shown++;
  }
  return shown;
}

/** What shows notifications while Havruta is closed gets the current list. */
async function whileClosed() {
  if ((await getKV("remind.ext", false)) || (await getKV("remind.watch", false))) await (await import("./viaExtension")).handOver();
  if ("periodicSync" in (globalThis.ServiceWorkerRegistration?.prototype ?? {})) await (await import("./daily")).leaveForDaily();
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Checks every minute while Havruta is open and unlocked. */
export function startReminders(t: (k: string, o?: Record<string, unknown>) => string, lang: () => string) {
  clearInterval(timer);
  const run = () => { if (vault.isUnlocked()) void whileClosed().catch(() => {}); if (vault.isUnlocked()) void checkReminders(t, lang()).catch((e) => console.warn("reminders", e)); };
  run();
  timer = setInterval(run, 60_000);
  return () => clearInterval(timer);
}

// ---------- calendar export ----------

export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
export const icsDate = (sec: number) => new Date(sec * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** RFC 5545 folds lines at 75 octets; Hebrew is 2 bytes a letter, so fold by bytes without splitting a character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const parts: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length ? 74 : 75; // continuation lines start with a space
    if (bytes + n > limit) { parts.push(cur); cur = ""; bytes = 0; }
    cur += ch;
    bytes += n;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

export function buildIcs(items: DueItem[], offsets: number[], siteUrl: string, labels: { prefix: string; moved?: string }, nowSec = Math.floor(Date.now() / 1000)): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Havruta//Deadlines//HE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Havruta"];
  for (const i of items) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:havruta-${i.id.replace(/[^\w.-]/g, "_")}@havruta-app.github.io`,
      `DTSTAMP:${icsDate(nowSec)}`,
      `DTSTART:${icsDate(i.due - 1800)}`,
      `DTEND:${icsDate(i.due)}`,
      `SUMMARY:${icsText(`${labels.prefix} ${i.name}`)}`,
      `DESCRIPTION:${icsText(`${i.courseName}${i.originalDue ? `\n${labels.moved ?? "Moodle"}: ${new Date(i.originalDue * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}\n${siteUrl}${i.url}`)}`,
      `URL:${siteUrl}${i.url}`,
    );
    for (const h of offsets) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(i.name)}`, `TRIGGER:-PT${h}H`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(i: DueItem, siteUrl: string, prefix: string): string {
  const u = new URL("https://calendar.google.com/calendar/render");
  u.searchParams.set("action", "TEMPLATE");
  u.searchParams.set("text", `${prefix} ${i.name}`);
  u.searchParams.set("dates", `${icsDate(i.due - 1800)}/${icsDate(i.due)}`);
  u.searchParams.set("details", `${i.courseName}\n${siteUrl}${i.url}`);
  return u.toString();
}

export function downloadIcs(text: string, fileName = "havruta-deadlines.ics") {
  track("export-ics");
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const siteUrl = () => `${location.origin}${location.pathname}`;

/** Ask for notification permission (must come from a click) and turn reminders on. */
export async function enable(): Promise<"granted" | "denied" | "unsupported"> {
  if (!notificationsSupported()) return "unsupported";
  const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (p !== "granted") return "denied";
  await setKV("reminders.enabled", true);
  return "granted";
}
