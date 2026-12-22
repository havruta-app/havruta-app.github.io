/**
 * Six course colors, used everywhere a course shows up (agenda, deadlines, timetable, messages, cards).
 * They reach the page as CSS variables: --course-bg, --course-border, --course-accent, --course-text.
 */
import type { CSSProperties } from "react";

export const TONES = ["sky", "violet", "mint", "amber", "rose", "teal"] as const;
export type Tone = (typeof TONES)[number] | "slate";
// background, accent, text (light) · accent, text (dark)
const C: Record<Tone, [string, string, string, string, string]> = {
  sky: ["#ebf5ff", "#3b82f6", "#1d4ed8", "#60a5fa", "#93c5fd"],
  violet: ["#f3eeff", "#8b5cf6", "#6d28d9", "#a78bfa", "#c4b5fd"],
  mint: ["#e9f8f0", "#10b981", "#047857", "#34d399", "#6ee7b7"],
  amber: ["#fef6e6", "#f59e0b", "#b45309", "#fbbf24", "#fcd34d"],
  rose: ["#fff0f3", "#f43f5e", "#be123c", "#fb7185", "#fda4af"],
  teal: ["#eafaf9", "#14b8a6", "#0f766e", "#2dd4bf", "#5eead4"],
  slate: ["#eef1f6", "#64748b", "#475569", "#94a3b8", "#cbd5e1"],
};
/** One value for light and one for dark, for inline styles (index.css switches --L and --D). Unlike light-dark(), older Safari has it too. */
export const ld = (light: string, dark: string) => `var(--L,${light})var(--D,${dark})`;
/** A gradient as an inline style: theme colors ("sky-100"), or any CSS color. "white" follows the card surface in dark mode. */
export const grad = (to: string, ...stops: string[]): CSSProperties => ({
  backgroundImage: `linear-gradient(to ${to}, ${stops.map((s) => (s.startsWith("white") ? s.replace("white", ld("#fff", "#131e33")) : /^[a-z]+-\d+$/.test(s) ? `var(--color-${s})` : s)).join(", ")})`,
});
export function toneVars(tone: Tone): CSSProperties {
  const [bg, accent, text, accentDark, textDark] = C[tone];
  return {
    "--course-bg": ld(bg, `${accent}24`), "--course-border": ld(`${accent}38`, `${accent}4d`),
    "--course-accent": ld(accent, accentDark), "--course-text": ld(text, textDark),
  } as CSSProperties;
}

const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const pref = (key: string) => TONES[hash(key) % TONES.length];

/** Colors for a set of courses shown together: each keeps its own color, and a clash moves to the next free one. */
export function assignTones(keys: string[], fixed: (key: string) => Tone | undefined = () => undefined): Map<string, Tone> {
  const out = new Map<string, Tone>(), used = new Map<Tone, number>(), list = [...new Set(keys)].sort();
  const put = (k: string, tone: Tone) => { out.set(k, tone); used.set(tone, (used.get(tone) ?? 0) + 1); };
  for (const k of list) { const f = fixed(k); if (f) put(k, f); }
  for (const k of list) {
    if (out.has(k)) continue;
    const start = TONES.indexOf(pref(k) as (typeof TONES)[number]), min = Math.min(...TONES.map((x) => used.get(x) ?? 0));
    const tone = TONES.map((_, i) => TONES[(start + i) % TONES.length]).find((x) => (used.get(x) ?? 0) === min)!;
    put(k, tone);
  }
  return out;
}

let mine = new Map<string, Tone>();
/** The student's own courses, set once at the top of the app (App.tsx), so every screen agrees on a course's color. */
export function setCourseTones(courses: { courseHash: string; fullname: string; courseCode?: string }[]): void {
  const m = assignTones(courses.map((c) => c.courseHash || c.fullname));
  for (const c of courses) { const t = m.get(c.courseHash || c.fullname)!; m.set(c.fullname, t); if (c.courseCode) m.set(c.courseCode, t); }
  mine = m;
}
export const toneOf = (key: string): Tone => mine.get(key) ?? pref(key);
/** Colors for a timetable: courses the student already has keep their color. */
export const planTones = (codes: string[]) => assignTones(codes, (k) => mine.get(k));

/** A colored block with an accent bar at its start (agenda, week view, timetable). */
export const courseBlock = (tone: Tone): CSSProperties => ({ ...toneVars(tone), background: "var(--course-bg)", color: "var(--course-text)", borderInlineStart: "3px solid var(--course-accent)" });
