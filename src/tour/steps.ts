/** The guided tour's stops. Pure data, so tests can check every stop has texts and a target. */
import { db } from "../db/db";

export interface TourStep {
  id: string;
  icon: string;
  /** Where to go first: a hash route, or a function that finds one (e.g. the first course). */
  route?: string | (() => Promise<string>);
  /** A data-tour="…" anchor to light up; no target means a centred card. */
  target?: string;
  /** About the student's courses: skipped while there are none. */
  data?: boolean;
}

async function firstCourse(tab: string): Promise<string> {
  const c = (await db.courses.toArray()).find((x) => x.role !== "staff") ?? (await db.courses.toCollection().first());
  return c ? `#/course/${encodeURIComponent(c.id)}?tab=${tab}` : "#/courses";
}

export const TOUR_STEPS: TourStep[] = [
  { id: "welcome", icon: "party", route: "#/" },
  { id: "deadlines", icon: "clipboard", route: "#/", target: "deadlines", data: true },
  { id: "agenda", icon: "calendar", route: "#/", target: "agenda", data: true },
  { id: "messages", icon: "megaphone", route: "#/", target: "messages", data: true },
  { id: "courses", icon: "book", route: "#/courses", target: "course-list", data: true },
  { id: "course", icon: "folderOpen", route: () => firstCourse("materials"), target: "tabs", data: true },
  { id: "exams", icon: "history", route: () => firstCourse("exams"), target: "exams", data: true },
  { id: "calendar", icon: "calendar", route: "#/calendar", target: "cal-views" },
  { id: "groups", icon: "users", route: "#/groups", target: "groups" },
  { id: "tools", icon: "notebook", route: "#/notes", target: "tools" },
  { id: "assistant", icon: "chat", target: "assistant" },
  { id: "done", icon: "party" },
];

/** A new Havruta has no courses yet, so its tour is shorter and ends with how to bring them. */
export const stepsFor = (hasCourses: boolean, demo: boolean): TourStep[] => TOUR_STEPS.filter((s) => hasCourses || !s.data)
  .map((s) => (s.id === "done" && !demo ? { ...s, id: hasCourses ? "doneReal" : "doneNew", route: "#/" } : s));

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
