/**
 * One-way sync from Havruta to a dedicated "חברותא (Havruta)" calendar in the user's Google Calendar.
 * Scope calendar.app.created: Havruta can only see and change calendars it created itself, never the
 * user's other calendars. Event ids are derived from Havruta ids, so syncing again updates the same
 * events; events Havruta made last time that are gone now are deleted. Runs only on the user's click.
 */
import { classInWeek, db, getKV, setKV, type ClassSlot } from "../db/db";
import type { DueItem } from "../reminders";
import { termAt, termDates } from "../schedule/semesterDates";

export const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const API = "https://www.googleapis.com/calendar/v3";
const CAL_KEY = "gcal.calendarId";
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

/** The events to put in Google: weekly classes (repeating) and dated items. Pure, for tests. */
export function buildEvents(classes: ClassSlot[], due: DueItem[], o: { tz: string; site: string; now: Date; deadlinePrefix: string }): { key: string; body: Record<string, unknown> }[] {
  const out: { key: string; body: Record<string, unknown> }[] = [];
  for (const c of classes) {
    if (c.deleted) continue;
    // First meeting: the class day on or after its first teaching day (or this week).
    const from = c.from ? new Date(`${c.from}T00:00:00`) : new Date(o.now.getFullYear(), o.now.getMonth(), o.now.getDate() - o.now.getDay());
    const first = new Date(from); first.setDate(first.getDate() + ((c.day - first.getDay() + 7) % 7));
    if (!classInWeek(c, first)) continue;
    const [sh, sm] = c.start.split(":").map(Number), [eh, em] = c.end.split(":").map(Number);
    const s = new Date(first); s.setHours(sh, sm, 0, 0);
    const e = new Date(first); e.setHours(eh, em, 0, 0);
    // Always with a last day: a typed class that has none goes up to the end of its semester.
    const until = c.until ?? termDates(termAt(first)).endIso;
    out.push({ key: `class:${c.id}`, body: {
      summary: c.title, location: c.location || undefined, description: c.who || undefined,
      start: { dateTime: localIso(s), timeZone: o.tz }, end: { dateTime: localIso(e), timeZone: o.tz },
      recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until.replace(/-/g, "")}T235959Z`], colorId: c.kind === "tutorial" ? "2" : c.kind === "lab" ? "6" : "9",
    } });
  }
  for (const i of due) {
    if (i.personal?.done) continue;
    const at = new Date(i.due * 1000);
    const link = `${o.site}${i.url}`;
    let start: Record<string, string>, end: Record<string, string>;
    if (i.personal?.allDay) { const n = new Date(at); n.setDate(n.getDate() + 1); start = { date: dayIso(at) }; end = { date: dayIso(n) }; }
    else if (i.personal?.end) { start = { dateTime: localIso(at), timeZone: o.tz }; end = { dateTime: localIso(new Date(i.personal.end * 1000)), timeZone: o.tz }; }
    else if (i.personal && i.personal.kind !== "homework") { start = { dateTime: localIso(at), timeZone: o.tz }; end = { dateTime: localIso(new Date(at.getTime() + 3600_000)), timeZone: o.tz }; }
    else { start = { dateTime: localIso(new Date(at.getTime() - 1800_000)), timeZone: o.tz }; end = { dateTime: localIso(at), timeZone: o.tz }; }
    const deadline = !i.personal || i.personal.kind === "homework";
    out.push({ key: `due:${i.id}`, body: {
      summary: deadline ? `${o.deadlinePrefix} ${i.name}` : i.name, description: [i.courseName, link].filter(Boolean).join("\n"),
      start, end, colorId: i.personal?.kind === "exam" ? "11" : deadline ? "5" : undefined, source: { title: "Havruta", url: link },
    } });
  }
  return out;
}

async function call(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" } });
}

async function calendarId(token: string, tz: string): Promise<string> {
  const saved = await getKV<string>(CAL_KEY, "");
  if (saved) {
    const r = await call(token, `/calendars/${encodeURIComponent(saved)}`);
    if (r.ok) return saved;
  }
  const r = await call(token, "/calendars", { method: "POST", body: JSON.stringify({ summary: GCAL_NAME, timeZone: tz, description: "https://havruta-app.github.io" }) });
  if (!r.ok) throw new Error(`GCAL_${r.status}`);
  const id = (await r.json()).id as string;
  await setKV(CAL_KEY, id);
  await setKV(IDS_KEY, []);
  return id;
}

/** Push everything for the next ~4 months. Returns how many events were written and removed. */
export async function syncToGoogle(token: string, opts: { deadlinePrefix: string; onProgress?: (done: number, total: number) => void }): Promise<{ written: number; removed: number }> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jerusalem";
  const now = new Date();
  const { dueBetween } = await import("../reminders");
  const [classes, due] = await Promise.all([db.classes.toArray(), dueBetween(Math.floor(now.getTime() / 1000) - 86400, Math.floor(now.getTime() / 1000) + 120 * 86400)]);
  const events = buildEvents(classes, due, { tz, site: `${location.origin}${location.pathname}`, now, deadlinePrefix: opts.deadlinePrefix });
  const cal = encodeURIComponent(await calendarId(token, tz));
  const ids = await Promise.all(events.map((e) => eventId(e.key)));
  let done = 0, written = 0;
  const queue = events.map((e, k) => ({ id: ids[k], body: { ...e.body, id: ids[k], status: "confirmed" } }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      let r = await call(token, `/calendars/${cal}/events/${job.id}`, { method: "PUT", body: JSON.stringify(job.body) });
      if (r.status === 404) r = await call(token, `/calendars/${cal}/events`, { method: "POST", body: JSON.stringify(job.body) });
      if (r.status === 401 || r.status === 403) throw new Error(`GCAL_${r.status}`);
      if (r.ok) written++;
      opts.onProgress?.(++done, events.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const keep = new Set(ids);
  const before = await getKV<string[]>(IDS_KEY, []);
  let removed = 0;
  for (const id of before.filter((x) => !keep.has(x))) {
    const r = await call(token, `/calendars/${cal}/events/${id}`, { method: "DELETE" });
    if (r.ok || r.status === 404 || r.status === 410) removed++;
  }
  await setKV(IDS_KEY, ids);
  await setKV("gcal.lastSync", Date.now());
  return { written, removed };
}
