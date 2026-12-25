/** What the timetable grids share. */
import { useTranslation } from "react-i18next";
import { toneVars, type Tone } from "../components/ui/palette";

export const DAYS = [0, 1, 2, 3, 4, 5];
export const HOURS = Array.from({ length: 17 }, (_, i) => 6 + i); // 06:00 … 22:00

/** A course's color as a bar at the start of its row. */
export const bar = (tones: Map<string, Tone>, code: string) => ({ ...toneVars(tones.get(code) ?? "slate"), borderInlineStartWidth: 4, borderInlineStartColor: "var(--course-accent)" });

/** A day over its column. On a phone only the Hebrew letter: a cut-off "Thursday" (ה׳) reads as "Friday" (ו׳). */
export function DayHead({ d }: { d: number }) {
  const { i18n } = useTranslation(), at = new Date(2024, 0, 7 + d);
  const name = (weekday: "short" | "narrow") => new Intl.DateTimeFormat(i18n.language, { weekday }).format(at);
  return i18n.language === "he" ? <><span className="sm:hidden">{name("narrow")}</span><span className="max-sm:hidden">{name("short")}</span></> : <>{name("short")}</>;
}
