/** Emails that belong to a course: the signals used to match them, and a small local cache so dates in them reach the calendar suggestions. */
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { staffOf } from "../courses/staff";
import { courseCodeOf, type CourseSig } from "./match";
import { learn, sendersOf } from "../algorithms/feedback";
import type { SyllabusState } from "../notes/syllabus";
import type { SourceMsg } from "../calendar/extract";

export const MAIL_CACHE = "mail.courseMsgs";
const DAY = 86400;

export function useCourseSigs(): CourseSig[] {
  const prefs = useCoursePrefs();
  return useLiveQuery(async () => {
    const courses = (await db.courses.toArray()).filter((c) => !isHidden(c.id, prefs));
    const by = await sendersOf();
    return Promise.all(courses.map(async (c) => {
      const [staff, sections, tasks, syl] = await Promise.all([staffOf(c.id), db.sections.where("courseId").equals(c.id).toArray(), db.assignments.where("courseId").equals(c.id).toArray(), getKV<SyllabusState | null>(`syllabus.${c.id}`, null)]);
      return {
      id: c.id, name: c.fullname, alias: courseName(c, prefs) !== c.fullname ? courseName(c, prefs) : undefined, code: courseCodeOf(c), shortname: c.shortname,
      staff: staff.map((s) => s.email ?? "").filter(Boolean), people: staff.map((s) => s.name).filter(Boolean),
      topics: [...(syl?.custom ?? []).map((x) => x.title), ...sections.map((x) => x.name)], tasks: tasks.map((x) => x.name),
      senders: [...by].filter(([, id]) => id === c.id).map(([a]) => a),
    }; }));
  }, [prefs]) ?? [];
}

/** Emails the student put in a course by hand ("" = none): this comes before any guess. */
export const MAIL_COURSE = "mail.course";
export async function setMailCourse(m: { id: string; subject: string; preview: string; from: { address: string } }, said: string, want: string) {
  const all = await getKV<Record<string, string>>(MAIL_COURSE, {}), keep = Object.entries({ ...all, [m.id]: want }).slice(-300);
  await setKV(MAIL_COURSE, Object.fromEntries(keep));
  await setKV(MAIL_CACHE, (await getKV<SourceMsg[]>(MAIL_CACHE, [])).filter((x) => x.id !== `mail:${m.id}`));
  await learn({ task: "mail", text: `${m.subject} ${m.preview}`, said, want, from: m.from.address.toLowerCase() });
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
