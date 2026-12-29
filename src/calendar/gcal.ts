/**
 * One-way sync from Havruta to a dedicated "חברותא (Havruta)" calendar in the user's Google Calendar.
 * Scope calendar.app.created: Havruta can only see and change calendars it created itself, never the
 * user's other calendars. Event ids are derived from Havruta ids, so syncing again updates the same
 * events; events Havruta made last time that are gone now are deleted. Runs only on the user's click.
 */
import { classInWeek, classOn, db, getKV, setKV, type ClassSlot } from "../db/db";
import type { DueItem } from "../reminders";
import { within } from "../util/timeout";
import { termAt, termDates } from "../schedule/semesterDates";

export const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const API = "https://www.googleapis.com/calendar/v3";
/** Our calendar in Google. It travels with the backup and with the pairing QR: the narrow permission we ask for cannot list calendars, so a device that does not know it would make another. */
export const CAL_KEY = "gcal.calendarId";
const IDS_KEY = "gcal.eventIds";
export const GCAL_NAME = "חברותא (Havruta)";

export interface GEvent { id: string; body: Record<string, unknown> }

const p2 = (n: number) => String(n).padStart(2, "0");
const localIso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:00`;
const dayIso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** Google event ids: 5–1024 chars of 0-9a-v. A SHA-256 of the Havruta id, in hex, fits. */
export async function eventId(key: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`havruta:${key}`));
  return "hv" + [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Google rings the phone at these times, also while Havruta is closed. A calendar an app creates has no reminders of its
 * own, so each event carries them. Google counts back from the event's start, at most 4 weeks, up to 5 times.
 */
function rings(minutes: number[]) {
  const m = [...new Set(minutes.map((x) => Math.round(x)))].filter((x) => x >= 0 && x <= 40320).slice(0, 5);
  return { useDefault: false, overrides: m.map((x) => ({ method: "popup", minutes: x })) };
}
const DEADLINE_MIN = 30; // a deadline is drawn as the half hour that ends at it

/** The events to put in Google: weekly classes (repeating) and dated items. Pure, for tests. */
export function buildEvents(classes: ClassSlot[], due: DueItem[], o: { tz: string; site: string; now: Date; deadlinePrefix: string; offsets?: number[]; classMin?: number }): { key: string; body: Record<string, unknown> }[] {
  const out: { key: string; body: Record<string, unknown> }[] = [];
  for (const c of classes) {
    if (c.deleted) continue;
    // First meeting: the class day on or after its first teaching day (or this week).
    const from = c.from ? new Date(`${c.from}T00:00:00`) : new Date(o.now.getFullYear(), o.now.getMonth(), o.now.getDate() - o.now.getDay());
    const first = new Date(from); first.setDate(first.getDate() + ((c.day - first.getDay() + 7) % 7));
    if (!classInWeek({ ...c, off: undefined }, first)) continue;
    const [sh, sm] = c.start.split(":").map(Number), [eh, em] = c.end.split(":").map(Number);
    const s = new Date(first); s.setHours(sh, sm, 0, 0);
    const e = new Date(first); e.setHours(eh, em, 0, 0);
    // Always with a last day: a typed class that has none goes up to the end of its semester.
    const until = c.until ?? termDates(termAt(first)).endIso;
    out.push({ key: `class:${c.id}`, body: {
      summary: c.title, location: c.location || undefined, description: c.who || undefined,
      start: { dateTime: localIso(s), timeZone: o.tz }, end: { dateTime: localIso(e), timeZone: o.tz },
      recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until.replace(/-/g, "")}T235959Z`, ...[...new Set([...(c.off ?? []), ...Object.keys(c.changes ?? {})])].map((d) => `EXDATE;TZID=${o.tz}:${d.replace(/-/g, "")}T${String(sh).padStart(2, "0")}${String(sm).padStart(2, "0")}00`)], colorId: c.kind === "tutorial" ? "2" : c.kind === "lab" ? "6" : "9",
      reminders: rings(o.classMin ? [o.classMin] : []),
    } });
    // A day that is different is taken out of the series and stands on its own.
    for (const d of Object.keys(c.changes ?? {})) {
      const x = classOn(c, new Date(`${d}T12:00:00`)); if (!x || x.cancelled) continue;
      out.push({ key: `class:${c.id}:${d}`, body: {
        summary: c.title, location: x.location || undefined, description: [x.change?.note, c.who].filter(Boolean).join("\n") || undefined,
        start: { dateTime: `${d}T${x.start}:00`, timeZone: o.tz }, end: { dateTime: `${d}T${x.end}:00`, timeZone: o.tz },
        colorId: c.kind === "tutorial" ? "2" : c.kind === "lab" ? "6" : "9", reminders: rings(o.classMin ? [o.classMin] : []),
      } });
    }
  }
  for (const i of due) {
    if (i.personal?.done) continue;
    const at = new Date(i.due * 1000);
    const link = `${o.site}${i.url}`;
    let start: Record<string, string>, end: Record<string, string>;
    if (i.personal?.allDay) { const n = new Date(at); if (i.personal.end) n.setTime(i.personal.end * 1000); n.setDate(n.getDate() + 1); start = { date: dayIso(at) }; end = { date: dayIso(n) }; }
    else if (i.personal?.end) { start = { dateTime: localIso(at), timeZone: o.tz }; end = { dateTime: localIso(new Date(i.personal.end * 1000)), timeZone: o.tz }; }
    else if (i.personal && i.personal.kind !== "homework") { start = { dateTime: localIso(at), timeZone: o.tz }; end = { dateTime: localIso(new Date(at.getTime() + 3600_000)), timeZone: o.tz }; }
    else { start = { dateTime: localIso(new Date(at.getTime() - 1800_000)), timeZone: o.tz }; end = { dateTime: localIso(at), timeZone: o.tz }; }
    const deadline = !i.personal || i.personal.kind === "homework";
    const before = i.personal?.remindMin ? [i.personal.remindMin] : (o.offsets ?? []).map((h) => h * 60);
    // A whole day starts at midnight: remind at nine in the morning of the days before.
    const ring = i.personal?.allDay ? before.filter((m) => m >= 1440).map((m) => m - 540) : before.map((m) => m - (start.dateTime === localIso(at) ? 0 : DEADLINE_MIN));
    out.push({ key: `due:${i.id}`, body: {
      summary: deadline ? `${o.deadlinePrefix} ${i.name}` : i.name, description: [i.courseName, link].filter(Boolean).join("\n"),
      start, end, colorId: i.personal?.kind === "exam" ? "11" : deadline ? "5" : undefined, source: { title: "Havruta", url: link }, reminders: rings(ring),
    } });
  }
  return out;
}

async function call(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API}${path}`, { ...init, signal: within(30_000), headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" } });
}

/** Google asks to slow down, or is out for a moment: try again twice, a little later. Permission errors are not that. */
export async function patient(send: () => Promise<Response>, waitMs = 800): Promise<Response> {
  for (let n = 0; ; n++) {
    const r = await send().catch((e) => { if (n >= 2) throw e; return null; });
    const later = !r || r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimitExceeded|quotaExceeded/i.test(await r.clone().text().catch(() => "")));
    if (r && (!later || n >= 2)) return r;
    await new Promise((ok) => setTimeout(ok, waitMs * 2 ** n));
  }
}

async function calendarId(token: string, tz: string, onCreated?: () => Promise<unknown>): Promise<string> {
  const saved = await getKV<string>(CAL_KEY, "");
  if (saved) {
    const r = await patient(() => call(token, `/calendars/${encodeURIComponent(saved)}`));
    if (r.ok) return saved;
    if (r.status !== 404 && r.status !== 410) throw new Error(`GCAL_${r.status}`); // only a deleted calendar is made again
  }
  const r = await call(token, "/calendars", { method: "POST", body: JSON.stringify({ summary: GCAL_NAME, timeZone: tz, description: "https://havruta-app.github.io" }) });
  if (!r.ok) throw new Error(`GCAL_${r.status}`);
  const id = (await r.json()).id as string;
  await setKV(CAL_KEY, id);
  await setKV(IDS_KEY, []);
  await onCreated?.().catch((e) => console.warn("calendar id", e)); // the calendar itself is fine
  return id;
}

const SENT_KEY = "gcal.sent"; // what Google has: a short mark for each class and dated item
const DAY = 86400;
export const CLASS_MIN = "gcal.classMin";
async function gather(deadlinePrefix: string) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jerusalem", now = new Date(), sec = Math.floor(now.getTime() / 1000);
  const { dueBetween, reminderSettings } = await import("../reminders");
  const [classes, due, { offsets }, classMin] = await Promise.all([db.classes.toArray(), dueBetween(sec - DAY, sec + 120 * DAY), reminderSettings(), getKV<number>(CLASS_MIN, 0)]);
  const site = `${location.origin}${location.pathname}`;
  return { tz, events: buildEvents(classes, due, { tz, site, now, deadlinePrefix, offsets, classMin }), marks: marksOf(classes, due, [offsets, classMin]) };
}
interface Marks { due: Record<string, number>; classes: string; rings: string }
export const marksOf = (classes: ClassSlot[], due: DueItem[], ring: unknown): Marks => ({
  due: Object.fromEntries(due.filter((i) => !i.personal?.done).map((i) => [i.id, i.due])),
  classes: JSON.stringify(classes.filter((c) => !c.deleted).map((c) => [c.id, c.day, c.start, c.end, c.until]).sort()), rings: JSON.stringify(ring),
});
/** How many things differ from what Google has, among the next two weeks: added, moved, or handed in meanwhile. */
export function behind(sent: Marks, now: Marks, sec: number): number {
  const soon = (t?: number) => t !== undefined && t > sec && t < sec + 14 * DAY;
  const ids = new Set([...Object.keys(sent.due), ...Object.keys(now.due)]);
  return [...ids].filter((id) => sent.due[id] !== now.due[id] && (soon(sent.due[id]) || soon(now.due[id]))).length + (sent.classes !== now.classes ? 1 : 0) + (sent.rings !== now.rings ? 1 : 0);
}
/** When the calendar was last updated (0: never), and how much changed since. */
export async function calendarState(): Promise<{ last: number; changed: number }> {
  const last = await getKV<number>("gcal.lastSync", 0);
  if (!last) return { last, changed: 0 };
  const sent = await getKV<Marks | null>(SENT_KEY, null);
  return { last, changed: sent ? behind(sent, (await gather("")).marks, Math.floor(Date.now() / 1000)) : 1 };
}

/** Push everything for the next ~4 months. Returns how many events were written and removed. */
export async function syncToGoogle(token: string, opts: { deadlinePrefix: string; /** Right after a new calendar was made: the moment to tell the other devices. */ onCreated?: () => Promise<unknown>; onProgress?: (done: number, total: number) => void }): Promise<{ written: number; removed: number; failed: number }> {
  const s = await gather(opts.deadlinePrefix), { tz, events } = s;
  const cal = encodeURIComponent(await calendarId(token, tz, opts.onCreated));
  const ids = await Promise.all(events.map((e) => eventId(e.key)));
  let done = 0, written = 0;
  const failed: string[] = [];
  const queue = events.map((e, k) => ({ key: e.key, id: ids[k], body: { ...e.body, id: ids[k], status: "confirmed" } }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { id, key, body } = job;
      let r = await patient(() => call(token, `/calendars/${cal}/events/${id}`, { method: "PUT", body: JSON.stringify(body) })).catch(() => null);
      if (r?.status === 404) r = await patient(() => call(token, `/calendars/${cal}/events`, { method: "POST", body: JSON.stringify(body) })).catch(() => null);
      if (r?.status === 401 || (r?.status === 403 && !/rateLimitExceeded|quotaExceeded/i.test(await r.clone().text().catch(() => "")))) throw new Error(`GCAL_${r.status}`);
      if (r?.ok) written++; else failed.push(key);
      opts.onProgress?.(++done, events.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const keep = new Set(ids);
  const before = await getKV<string[]>(IDS_KEY, []);
  let removed = 0;
  const left: string[] = []; // could not be removed now: tried again next time
  for (const id of before.filter((x) => !keep.has(x))) {
    const r = await patient(() => call(token, `/calendars/${cal}/events/${id}`, { method: "DELETE" })).catch(() => null);
    if (r && (r.ok || r.status === 404 || r.status === 410)) removed++; else left.push(id);
  }
  if (events.length && failed.length === events.length) throw new Error("GCAL_503");
  await setKV(IDS_KEY, [...ids, ...left]);
  // What did not get there is not marked as sent, so the app keeps saying that Google is behind.
  const marks = { ...s.marks, due: { ...s.marks.due } };
  for (const k of failed) if (k.startsWith("due:")) delete marks.due[k.slice(4)]; else marks.classes = "";
  await setKV(SENT_KEY, marks);
  await setKV("gcal.lastSync", Date.now());
  return { written, removed, failed: failed.length };
}
