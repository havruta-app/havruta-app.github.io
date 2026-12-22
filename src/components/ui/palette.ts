/**
 * Course colors, used everywhere a course shows up (agenda, deadlines, timetable, messages, cards).
 * They reach the page as CSS variables: --course-bg, --course-border, --course-accent, --course-text.
 */
import type { CSSProperties } from "react";
import { codeForms, courseCodeOf } from "../../mail/match";

export const TONES = ["sky", "violet", "mint", "amber", "rose", "teal"] as const;
/** More to choose from; a course gets one of these only when the student picks it. */
export const EXTRA_TONES = ["indigo", "pink", "orange", "lime", "slate"] as const;
export type Preset = (typeof TONES)[number] | (typeof EXTRA_TONES)[number];
/** One of the ready colors, or any color the student mixed ("#rrggbb"). */
export type Tone = Preset | `#${string}`;
// background, accent, text (light) · accent, text (dark)
const C: Record<Preset, [string, string, string, string, string]> = {
  sky: ["#ebf5ff", "#3b82f6", "#1d4ed8", "#60a5fa", "#93c5fd"],
  violet: ["#f3eeff", "#8b5cf6", "#6d28d9", "#a78bfa", "#c4b5fd"],
  mint: ["#e9f8f0", "#10b981", "#047857", "#34d399", "#6ee7b7"],
  amber: ["#fef6e6", "#f59e0b", "#b45309", "#fbbf24", "#fcd34d"],
  rose: ["#fff0f3", "#f43f5e", "#be123c", "#fb7185", "#fda4af"],
  teal: ["#eafaf9", "#14b8a6", "#0f766e", "#2dd4bf", "#5eead4"],
  indigo: ["#eef0ff", "#6366f1", "#4338ca", "#818cf8", "#a5b4fc"],
  pink: ["#fdf0f8", "#ec4899", "#be185d", "#f472b6", "#f9a8d4"],
  orange: ["#fff2e8", "#f97316", "#c2410c", "#fb923c", "#fdba74"],
  lime: ["#f3f9e5", "#84cc16", "#4d7c0f", "#a3e635", "#bef264"],
  slate: ["#eef1f6", "#64748b", "#475569", "#94a3b8", "#cbd5e1"],
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, part: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * part).toString(16).padStart(2, "0")).join("")}`; };
const lum = (hex: string) => { const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Moves a color toward black or white only as far as it takes to stand out on `on`. */
const readable = (hex: string, on: string, toward: string, min: number) => { let c = hex; for (let i = 1; i <= 20 && contrast(c, on) < min; i++) c = mix(hex, toward, i / 20); return c; };
const mixed = new Map<string, (typeof C)[Preset]>();
/** The five shades of a color the student mixed: always readable, whatever they picked. */
function shades(tone: Tone): (typeof C)[Preset] {
  if (Object.hasOwn(C, tone)) return C[tone as Preset];
  let s = mixed.get(tone);
  if (!s) {
    const bg = mix(tone, "#ffffff", 0.9), dark = mix("#131e33", tone, 0.14);
    mixed.set(tone, s = [bg, readable(tone, "#ffffff", "#000000", 1.8), readable(tone, bg, "#000000", 4.6), readable(tone, dark, "#ffffff", 3), readable(tone, dark, "#ffffff", 6)]);
  }
  return s;
}
export const isTone = (x: unknown): x is Tone => typeof x === "string" && (Object.hasOwn(C, x) || /^#[0-9a-f]{6}$/.test(x));

/** One value for light and one for dark, for inline styles (index.css switches --L and --D). Unlike light-dark(), older Safari has it too. */
export const ld = (light: string, dark: string) => `var(--L,${light})var(--D,${dark})`;
/** A gradient as an inline style: theme colors ("sky-100"), or any CSS color. "white" follows the card surface in dark mode. */
export const grad = (to: string, ...stops: string[]): CSSProperties => ({
  backgroundImage: `linear-gradient(to ${to}, ${stops.map((s) => (s.startsWith("white") ? s.replace("white", ld("#fff", "#131e33")) : /^[a-z]+-\d+$/.test(s) ? `var(--color-${s})` : s)).join(", ")})`,
});
export function toneVars(tone: Tone): CSSProperties {
  const [bg, accent, text, accentDark, textDark] = shades(tone);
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

/** Colors the student chose: by course (its hash, or its name), by timetable code, or by the title of a class with no course. */
export type CourseColors = Record<string, Tone>;
type ToneCourse = { courseHash: string; fullname: string; shortname?: string; courseCode?: string; semester?: string };
/** The ways a course code is written: "00440268" in one place is "440268" in another. */
const codesOf = (c: ToneCourse) => { const code = courseCodeOf(c); return code ? [...new Set([code, ...codeForms(code)])] : []; };
export const colorKey = (c: Pick<ToneCourse, "courseHash" | "fullname">) => c.courseHash || c.fullname;

let auto = new Map<string, Tone>(), mine = auto, chosen = new Map<string, Tone>(), owner = new Map<string, string>(), version = 0;
/**
 * The student's own courses, set once at the top of the app (App.tsx), so every screen agrees on a course's color.
 * A chosen color changes that course only: the others keep the ones they had.
 */
export function setCourseTones(courses: ToneCourse[], colors: CourseColors = {}): void {
  const list = [...courses].sort((a, b) => (a.semester ?? "").localeCompare(b.semester ?? "")); // one code, several years: the newest wins
  chosen = new Map(Object.entries(colors ?? {}).filter((x): x is [string, Tone] => isTone(x[1])));
  const m = assignTones(list.map(colorKey));
  const fill = (tone: (c: ToneCourse) => Tone, to: Map<string, Tone>) => { for (const c of list) { const t = tone(c); to.set(colorKey(c), t); to.set(c.fullname, t); for (const k of codesOf(c)) to.set(k, t); } return to; };
  auto = fill((c) => m.get(colorKey(c))!, new Map());
  mine = fill((c) => chosen.get(colorKey(c)) ?? codesOf(c).map((k) => chosen.get(k)).find(Boolean) ?? m.get(colorKey(c))!, new Map(chosen));
  owner = new Map(list.flatMap((c) => codesOf(c).map((k) => [k, colorKey(c)] as const)));
  version++;
}
/** Changes whenever any color does: for memoised lists of colors. */
export const tonesVersion = () => version;
/** Where a timetable course's color is kept: with its Moodle course when there is one. */
export const keyOfCode = (code: string) => owner.get(code) ?? code;
export const toneOf = (key: string): Tone => mine.get(key) ?? pref(key);
/** Colors for a timetable: courses the student already has keep their color. */
export function planTones(codes: string[]) {
  const m = assignTones(codes, (k) => auto.get(k));
  for (const k of m.keys()) if (chosen.has(k) || auto.has(k)) m.set(k, mine.get(k)!);
  return m;
}

/** A colored block with an accent bar at its start (agenda, week view, timetable). */
export const courseBlock = (tone: Tone): CSSProperties => ({ ...toneVars(tone), background: "var(--course-bg)", color: "var(--course-text)", borderInlineStart: "3px solid var(--course-accent)" });
