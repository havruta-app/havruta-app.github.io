/** The guided tour's stops. Pure data, so tests can check every stop has texts and a target. */
import { db } from "../db/db";

export interface TourStep {
  id: string;
  icon: string;
  /** Where to go first: a hash route, or a function that finds one (e.g. the first course). */
  route?: string | (() => Promise<string>);
  /** A data-tour="…" anchor to light up; no target means a centred card. */
  target?: string;
}

async function firstCourse(tab: string): Promise<string> {
  const c = (await db.courses.toArray()).find((x) => x.role !== "staff") ?? (await db.courses.toCollection().first());
  return c ? `#/course/${encodeURIComponent(c.id)}?tab=${tab}` : "#/courses";
}

export const TOUR_STEPS: TourStep[] = [
  { id: "welcome", icon: "👋", route: "#/" },
  { id: "deadlines", icon: "📝", route: "#/", target: "deadlines" },
  { id: "agenda", icon: "🗓️", route: "#/", target: "agenda" },
  { id: "messages", icon: "📣", route: "#/", target: "messages" },
  { id: "courses", icon: "📚", route: "#/courses", target: "course-list" },
  { id: "course", icon: "📂", route: () => firstCourse("materials"), target: "tabs" },
  { id: "exams", icon: "📜", route: () => firstCourse("exams"), target: "exams" },
  { id: "calendar", icon: "📅", route: "#/calendar", target: "cal-views" },
  { id: "groups", icon: "👥", route: "#/groups", target: "groups" },
  { id: "tools", icon: "📓", route: "#/notes", target: "tools" },
  { id: "assistant", icon: "💬", target: "assistant" },
  { id: "done", icon: "🎉" },
];

export const TOUR_DONE = "havruta.tour.done";
export const tourDone = () => { try { return localStorage.getItem(TOUR_DONE) === "1"; } catch { return true; } };
export const startTour = () => window.dispatchEvent(new Event("havruta:tour"));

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
