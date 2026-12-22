/** Emails that belong to a course: the signals used to match them, and a small local cache so dates in them reach the calendar suggestions. */
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { staffOf } from "../courses/staff";
import { courseCodeOf, type CourseSig } from "./match";
import type { SourceMsg } from "../calendar/extract";

export const MAIL_CACHE = "mail.courseMsgs";
const DAY = 86400;

export function useCourseSigs(): CourseSig[] {
  const prefs = useCoursePrefs();
  return useLiveQuery(async () => {
    const courses = (await db.courses.toArray()).filter((c) => !isHidden(c.id, prefs));
    return Promise.all(courses.map(async (c) => ({
      id: c.id, name: c.fullname, alias: courseName(c, prefs) !== c.fullname ? courseName(c, prefs) : undefined, code: courseCodeOf(c), shortname: c.shortname,
      staff: (await staffOf(c.id)).map((s) => s.email ?? "").filter(Boolean),
    })));
  }, [prefs]) ?? [];
}

/** Remembers course emails (id, course, subject, text, time) for 45 days, newest 200. Bodies stay on this device. */
export async function rememberCourseMail(items: SourceMsg[]) {
  if (!items.length) return;
  const cur = await getKV<SourceMsg[]>(MAIL_CACHE, []);
  const by = new Map(cur.map((m) => [m.id, m]));
  for (const m of items) { const prev = by.get(m.id); by.set(m.id, prev && prev.text.length > m.text.length ? { ...m, text: prev.text } : m); }
  const from = Date.now() / 1000 - 45 * DAY;
  await setKV(MAIL_CACHE, [...by.values()].filter((m) => m.created > from).sort((a, b) => b.created - a.created).slice(0, 200));
}
