/**
 * One place that decides how a calendar item looks, so the week, the agenda and the month always agree.
 * The color says which course it is (or, with no course, what kind of item); the shape says what it is:
 *   lecture  solid bar · tutorial  dashed bar · lab  dotted bar · deadline and task  thin frame ·
 *   exam  filled in strongly · planned study  dashed frame.
 */
import type { CSSProperties } from "react";
import type { ClassSlot, Course, StudyBlock } from "../db/db";
import type { DueItem } from "../reminders";
import type { IconName } from "../components/ui/AppIcons";
import { MODULE_ICON } from "../components/look";
import { ld, planTones, toneOf, toneVars, type Tone } from "../components/ui/palette";

export type CalType = "lecture" | "tutorial" | "lab" | "other" | "deadline" | "homework" | "task" | "meeting" | "exam" | "study";
export interface CalLook { type: CalType; tone: Tone; icon: IconName }

const CLASS_ICON: Record<ClassSlot["kind"], IconName> = { lecture: "mic", tutorial: "pencil", lab: "flask", other: "pin" };
/** Items that belong to no course keep a color of their own kind. */
const KIND_TONE: Record<"homework" | "task" | "meeting" | "exam", Tone> = { homework: "amber", task: "teal", meeting: "sky", exam: "rose" };

/** The course code inside an id made by the timetable: "tt:<code>:<group>…", "tt-exam-<code>-A", "exam-<code>-B". */
export const codeIn = (id: string) => /^tt:([^:]+):/.exec(id)?.[1] ?? /^(?:plan:)?(?:tt-)?exam-(.+)-[AB]$/.exec(id)?.[1];

export function calendarLook(courses: Pick<Course, "id" | "fullname" | "courseHash">[], classes: Pick<ClassSlot, "id">[] = []) {
  const byId = new Map(courses.map((c) => [c.id, toneOf(c.courseHash || c.fullname)]));
  // Imported timetable rows without a Moodle course: the same colors the timetable screen gives them.
  const byCode = planTones(classes.flatMap((c) => codeIn(c.id) ?? []));
  const course = (courseId?: string, id = "") => {
    const code = codeIn(id);
    return (courseId ? byId.get(courseId) : undefined) ?? (code ? byCode.get(code) ?? toneOf(code) : undefined);
  };
  return {
    ofClass: (c: Pick<ClassSlot, "id" | "courseId" | "title" | "kind">): CalLook => ({ type: c.kind, icon: CLASS_ICON[c.kind], tone: course(c.courseId, c.id) ?? toneOf(c.title) }),
    ofDue: (x: Pick<DueItem, "id" | "courseId" | "courseName" | "kind" | "personal">): CalLook => {
      const type = x.personal?.kind ?? "deadline";
      return { type, icon: MODULE_ICON[x.kind] ?? "clipboard", tone: course(x.courseId, x.id) ?? (x.personal ? KIND_TONE[x.personal.kind] : x.courseName ? toneOf(x.courseName) : "amber") };
    },
    ofStudy: (b: Pick<StudyBlock, "courseId">): CalLook => ({ type: "study", icon: "book", tone: course(b.courseId) ?? "violet" }),
  };
}
export type CalendarLook = ReturnType<typeof calendarLook>;

/** Inline style of an item's chip or block. Text stays readable on its background in both themes. */
export function calStyle({ type, tone }: Pick<CalLook, "type" | "tone">): CSSProperties {
  const v = toneVars(tone), bar = (style: string) => ({ borderInlineStart: `3px ${style} var(--course-accent)` });
  const tint = { ...v, background: "var(--course-bg)", color: "var(--course-text)" };
  if (type === "exam") return { ...v, background: "var(--course-text)", color: ld("#fff", "#0f1b33"), ...bar("solid") };
  if (type === "study") return { ...tint, border: "1px dashed var(--course-accent)" };
  if (type === "tutorial") return { ...tint, ...bar("dashed") };
  if (type === "lab") return { ...tint, ...bar("dotted") };
  if (type === "lecture" || type === "other") return { ...tint, ...bar("solid") };
  return { ...tint, boxShadow: "inset 0 0 0 1px var(--course-border)", ...bar("solid") };
}
