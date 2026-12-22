/**
 * After the exam: how long the staff has to publish grades, and a polite, factual appeal text.
 * The number of days differs between institutions, so it is the student's setting, never presented as law.
 */
export interface Regulation { mode: "calendar" | "business"; days: number }
export const DEFAULT_RULE: Regulation = { mode: "calendar", days: 14 };
export const RULE_KEY = "appeal.rule";

let hebrew: Intl.DateTimeFormat | null = null;
/** Holidays when universities are closed, from the browser's Hebrew calendar (approximate for Independence Day, which can shift). */
export function isHoliday(d: Date): boolean {
  hebrew ??= new Intl.DateTimeFormat("en-u-ca-hebrew", { month: "long", day: "numeric" });
  const p = hebrew.formatToParts(d), day = Number(p.find((x) => x.type === "day")?.value), m = p.find((x) => x.type === "month")?.value ?? "";
  if (m === "Tishri") return day <= 2 || day === 9 || day === 10 || (day >= 14 && day <= 22);
  if (m === "Elul") return day === 29;
  if (m === "Nisan") return day >= 14 && day <= 21;
  if (m === "Iyar") return day === 5;
  if (m === "Sivan") return day === 5 || day === 6;
  return false;
}
const isOff = (d: Date) => d.getDay() === 5 || d.getDay() === 6 || isHoliday(d);

export interface Elapsed { passed: number; total: number; over: boolean; until: Date }
/** Days since the exam, counted from the day after it. */
export function elapsed(examMs: number, now: number, rule: Regulation): Elapsed {
  const total = Math.min(120, Math.max(1, Math.round(rule.days) || DEFAULT_RULE.days));
  const d = new Date(examMs); d.setHours(12, 0, 0, 0);
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  let passed = 0, count = 0, until = new Date(d);
  for (let i = 0; i < 400; i++) {
    d.setDate(d.getDate() + 1);
    const counts = rule.mode === "calendar" || !isOff(d);
    if (counts) { count++; if (count === total) until = new Date(d); }
    if (d <= today && counts) passed++;
    if (count >= total && d > today) break;
  }
  return { passed, total, over: passed > total, until };
}

export type Reason = "sum" | "solution" | "rubric";
export interface AppealPoint { q: string; got: string; want: string; reason: Reason; why: string }
export interface AppealInput { lang: "he" | "en"; course: string; item: string; student: string; grade?: string; points: AppealPoint[] }

const REASON: Record<"he" | "en", Record<Reason, string>> = {
  he: { sum: "טעות בסיכום הנקודות", solution: "פתרון חלופי נכון", rubric: "אי-התאמה למחוון הבדיקה" },
  en: { sum: "Arithmetic error in the points", solution: "A valid alternative solution", rubric: "Mismatch with the grading rubric" },
};
export function appealText(i: AppealInput): { subject: string; body: string } {
  const he = i.lang === "he", line = (s: string) => s.replace(/\s+/g, " ").trim();
  const points = i.points.filter((p) => line(p.q) || line(p.why));
  const rows = points.flatMap((p, k) => {
    const head = he ? `${k + 1}. שאלה/סעיף ${line(p.q) || "___"}` : `${k + 1}. Question ${line(p.q) || "___"}`;
    const pts = [line(p.got) && (he ? `ניקוד שהתקבל: ${line(p.got)}` : `Points received: ${line(p.got)}`), line(p.want) && (he ? `ניקוד מבוקש: ${line(p.want)}` : `Points requested: ${line(p.want)}`)].filter(Boolean).join(" · ");
    return [head, ...(pts ? [`   ${pts}`] : []), `   ${he ? "מהות הפנייה" : "Reason"}: ${REASON[i.lang][p.reason]}`, ...(p.why.trim() ? [`   ${he ? "נימוק" : "Explanation"}: ${line(p.why)}`] : []), ""];
  });
  const course = line(i.course), item = line(i.item), name = line(i.student) || "________";
  return he ? {
    subject: `ערעור על ציון – ${item} – ${course}`,
    body: ["שלום רב,", "", `שמי ${name}, ואני פונה בבקשה לבדיקה חוזרת של ${item} בקורס ${course}${i.grade ? ` (ציון נוכחי: ${line(i.grade)})` : ""}.`, "להלן הסעיפים שאבקש לבחון שוב:", "", ...rows, "אשמח לצרף הבהרות או עמודים מהמחברת הסרוקה במידת הצורך.", "תודה על הזמן ועל הבדיקה,", name].join("\n"),
  } : {
    subject: `Grade appeal – ${item} – ${course}`,
    body: ["Hello,", "", `My name is ${name}. I would like to request a review of ${item} in ${course}${i.grade ? ` (current grade: ${line(i.grade)})` : ""}.`, "These are the parts I am asking you to look at again:", "", ...rows, "I am happy to provide clarifications or the relevant pages of the scanned exam if needed.", "Thank you for your time,", name].join("\n"),
  };
}
