/** The guided tour's stops. Pure data, so tests can check every stop has texts and a target. */
import { db } from "../db/db";

export interface TourStep {
  id: string;
  icon: string;
  /** The subject it belongs to; the opening and closing cards have none. */
  topic?: Topic;
  /** Where to go first: a hash route, or a function that finds one (e.g. the first course). */
  route?: string | (() => Promise<string>);
  /** A data-tour="…" anchor to light up; no target means a centred card. */
  target?: string;
  /** About the student's courses: skipped while there are none. */
  data?: boolean;
  /** Points at something only a connected account shows: in the demo only. */
  demo?: boolean;
}

async function firstCourse(tab: string): Promise<string> {
  const c = (await db.courses.toArray()).find((x) => x.role !== "staff") ?? (await db.courses.toCollection().first());
  return c ? `#/course/${encodeURIComponent(c.id)}?tab=${tab}` : "#/courses";
}

async function firstGroup(): Promise<string> {
  const g = (await db.groups.toArray()).find((x) => !x.pair);
  return g ? `#/groups/${g.id}` : "#/groups";
}

/** The tour's subjects, in order: the welcome card offers them, and "next topic" jumps between them. */
export type Topic = "courses" | "exams" | "time" | "together" | "mail" | "study";

export const TOUR_STEPS: TourStep[] = [
  { id: "welcome", icon: "party", route: "#/" },
  { id: "deadlines", topic: "courses", icon: "clipboard", route: "#/", target: "deadlines", data: true },
  { id: "courses", topic: "courses", icon: "book", route: "#/courses", target: "course-list", data: true },
  { id: "course", topic: "courses", icon: "folderOpen", route: () => firstCourse("materials"), target: "tabs", data: true },
  { id: "courseAi", topic: "courses", icon: "sparkles", route: () => firstCourse("ai"), target: "course-ai", data: true },
  { id: "recordings", topic: "courses", icon: "video", route: "#/recordings", target: "recordings", data: true },
  { id: "examHub", topic: "exams", icon: "target", route: () => firstCourse("examhub"), target: "exam-hub", data: true },
  { id: "pastExams", topic: "exams", icon: "layers", route: () => firstCourse("exams"), target: "exams", data: true },
  { id: "grades", topic: "exams", icon: "chart", route: "#/grades", target: "grades", data: true },
  { id: "calendar", topic: "time", icon: "calendar", route: "#/calendar", target: "cal-views" },
  { id: "schedule", topic: "time", icon: "grid", route: "#/schedule", target: "schedule" },
  { id: "scheduleModes", topic: "time", icon: "sparkles", route: "#/schedule", target: "schedule-modes" },
  { id: "scheduleResult", topic: "time", icon: "calendar", route: "#/schedule", target: "schedule-result" },
  { id: "groups", topic: "together", icon: "users", route: "#/groups", target: "groups" },
  { id: "groupInside", topic: "together", icon: "chat", route: firstGroup, target: "group-tabs" },
  { id: "mail", topic: "mail", icon: "mail", route: "#/mail", target: "mail" },
  { id: "mailTools", topic: "mail", icon: "bulb", route: "#/mail", target: "mail-tools", demo: true },
  { id: "mailForward", topic: "mail", icon: "send", route: "#/mail", target: "mail-forward" },
  { id: "cards", topic: "study", icon: "layers", route: "#/cards", target: "tools" },
  { id: "tools", topic: "study", icon: "notebook", route: "#/notebooks", target: "tools" },
  { id: "assistant", icon: "chat", target: "assistant" },
  { id: "done", icon: "party" },
];

/** A new Havruta has no courses yet, so its tour is shorter and ends with how to bring them. */
export const stepsFor = (hasCourses: boolean, demo: boolean): TourStep[] => TOUR_STEPS.filter((s) => (hasCourses || !s.data) && (demo || !s.demo))
  .map((s) => (s.id === "done" && !demo ? { ...s, id: hasCourses ? "doneReal" : "doneNew", route: "#/" } : s));

/** The subjects of a tour, each with its place in the list of stops. */
export function topicsOf(steps: TourStep[]) {
  const out: { id: Topic; start: number; count: number }[] = [];
  steps.forEach((s, i) => { if (!s.topic) return; const last = out.at(-1); if (last?.id === s.topic) last.count++; else out.push({ id: s.topic, start: i, count: 1 }); });
  return out;
}

/** Where the card goes: below the target when it fits, else above, else beside it; always on screen. */
export function placeCard(r: { top: number; bottom: number; left: number; width: number }, vw: number, vh: number, cardW: number, cardH: number) {
  const gap = 14, margin = 12;
  const fitsBelow = vh - r.bottom >= cardH + gap + margin, fitsAbove = r.top >= cardH + gap + margin;
  const clampTop = (y: number) => Math.max(margin, Math.min(y, vh - cardH - margin));
  if (!fitsBelow && !fitsAbove) {
    const leftRoom = r.left - margin, rightRoom = vw - (r.left + r.width) - margin;
    if (Math.max(leftRoom, rightRoom) >= cardW + gap) {
      const left = rightRoom >= leftRoom ? r.left + r.width + gap : r.left - gap - cardW;
      return { top: clampTop(vh / 2 - cardH / 2), left, side: rightRoom >= leftRoom ? "right" as const : "left" as const, arrow: 0 };
    }
  }
  const below = fitsBelow || !fitsAbove;
  const top = clampTop(below ? r.bottom + gap : r.top - gap - cardH);
  const cx = r.left + r.width / 2;
  const left = Math.max(margin, Math.min(cx - cardW / 2, vw - cardW - margin));
  const arrow = Math.max(18, Math.min(cx - left, cardW - 18));
  return { top, left, side: below ? "below" as const : "above" as const, arrow };
}
