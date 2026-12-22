/** Semester names ("2026A") and where in the semester we are. */
import type { TFunction } from "i18next";
import type { ClassSlot, Course } from "../db/db";

export function semLabel(s: string, t: TFunction) {
  const m = /^(\d{4})([ABS])$/i.exec(s);
  if (!m) return s === "unknown" ? t("grades.sem.unknown") : s;
  const y = Number(m[1]);
  return t(`grades.sem.${m[2].toUpperCase()}`, { from: y, to: String(y + 1).slice(2) });
}

/** The semester we are in, if one of the courses belongs to it. Courses of a later semester that Moodle already lists don't count. */
export function currentSemester(courses: Pick<Course, "semester">[], now = new Date()): string | undefined {
  const m = now.getMonth(), year = now.getFullYear() - (m >= 8 ? 0 : 1);
  const part = m >= 8 || m < 2 ? "A" : m < 7 ? "B" : "S"; // Sep-Feb, Mar-Jul, August
  return courses.map((c) => (c.semester ?? "").toUpperCase()).filter((s) => /^\d{4}[ABS]$/.test(s) && Number(s.slice(0, 4)) === year && s[4] <= part).sort().at(-1);
}

/** Teaching week, known only when the timetable came with its dates: 1 in the week the classes start. */
export function teachingWeek(classes: Pick<ClassSlot, "from" | "until" | "deleted">[], now = new Date()): number | null {
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const from = classes.filter((c) => !c.deleted && c.from && c.until && c.from <= iso && iso <= c.until).map((c) => c.from!).sort()[0];
  if (!from) return null;
  const sunday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()).getTime();
  return Math.round((sunday(now) - sunday(new Date(`${from}T12:00:00`))) / (7 * 86_400_000)) + 1;
}
