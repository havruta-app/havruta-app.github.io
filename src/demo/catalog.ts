/** Demo mode's course catalog: a small Technion-style offering, so the timetable, generator and tree work with no network. */
import type { Lesson, PlanCourse } from "../schedule/model";
import type { Semester } from "../schedule/technion";

export const DEMO_SEMESTER: Semester = { year: 2026, semester: 201, start: "2027-03-14", end: "2027-06-25" };
const L = (day: number, from: string, to: string, type = "הרצאה", who = "", where = ""): Lesson => {
  const m = (s: string) => { const [h, x] = s.split(":").map(Number); return h * 60 + x; };
  return { type, day, start: m(from), end: m(to), ...(who ? { who } : {}), ...(where ? { where } : {}) };
};
const T = "תרגול", B = "מעבדה";
type Row = [string, string, string, number, string | undefined, string | undefined, string | undefined, Lesson[][]];
const ROWS: Row[] = [
  ["01040031", "חדו\"א 1מ׳", "Calculus 1M", 5.5, undefined, undefined, undefined, []],
  ["01040166", "אלגברה 1מ׳", "Algebra 1M", 5.5, undefined, undefined, undefined, []],
  ["02340129", "מבוא לתורת הקבוצות", "Intro to Set Theory", 3, undefined, undefined, undefined, []],
  ["02340114", "מבוא למדעי המחשב מ׳", "Intro to Computer Science M", 4, undefined, undefined, undefined, []],
  ["01140071", "פיזיקה 1", "Physics 1", 3.5, undefined, undefined, undefined, []],
  ["01040022", "חדו\"א 2מ׳", "Calculus 2M", 5, "01040031", undefined, undefined, []],
  ["02340218", "מבני נתונים 1", "Data Structures 1", 3, "02340114 ו-02340129", undefined, undefined, []],
  ["00440131", "אותות ומערכות", "Signals and Systems", 5, "01040022 ו-01040166", undefined, undefined, []],
  ["02340247", "אלגוריתמים 1", "Algorithms 1", 3, "02340218", "2027-07-04", "2027-08-29",
    [[L(0, "10:30", "12:30", "הרצאה", "ד״ר לוי", "טאוב 1"), L(1, "12:30", "13:30", T)], [L(0, "10:30", "12:30", "הרצאה", "ד״ר לוי", "טאוב 1"), L(3, "14:30", "15:30", T)], [L(2, "08:30", "10:30", "הרצאה", "פרופ׳ ברק", "טאוב 2"), L(2, "10:30", "11:30", T)]]],
  ["02360343", "תורת החישוביות", "Theory of Computation", 3, "02340129 ו-(02340218 או 02340247)", "2027-07-08", "2027-09-02",
    [[L(1, "10:30", "12:30", "הרצאה", "פרופ׳ כץ", "טאוב 3"), L(3, "10:30", "11:30", T)], [L(1, "10:30", "12:30", "הרצאה", "פרופ׳ כץ", "טאוב 3"), L(4, "12:30", "13:30", T)]]],
  ["02340123", "מערכות הפעלה", "Operating Systems", 4.5, "02340218 ו-02340118", "2027-07-13", "2027-09-06",
    [[L(2, "12:30", "14:30", "הרצאה", "ד״ר שגב", "טאוב 2"), L(4, "10:30", "12:30", T)], [L(3, "12:30", "14:30", "הרצאה", "ד״ר שגב", "טאוב 2"), L(4, "14:30", "16:30", T)]]],
  ["02340118", "ארגון ותכנות המחשב", "Computer Organization", 3, "02340114", "2027-07-15", "2027-09-08",
    [[L(0, "14:30", "16:30", "הרצאה", "ד״ר אורן", "טאוב 1"), L(1, "16:30", "17:30", T)], [L(3, "08:30", "10:30", "הרצאה", "ד״ר אורן", "טאוב 1"), L(3, "16:30", "17:30", T)]]],
  ["00460733", "אותות אקראיים", "Random Signals", 3, "00440131 ו-01040034", "2027-07-20", "2027-09-12",
    [[L(1, "08:30", "10:30", "הרצאה", "פרופ׳ דגן", "מאייר 1003"), L(2, "16:30", "17:30", T)]]],
  ["01040034", "מבוא להסתברות ח׳", "Intro to Probability", 3.5, "01040022 או 01040031", "2027-07-13", "2027-09-06",
    [[L(2, "14:30", "16:30", "הרצאה", "ד״ר פרץ", "אולמן 305"), L(0, "12:30", "13:30", T)], [L(4, "08:30", "10:30", "הרצאה", "ד״ר פרץ", "אולמן 305"), L(4, "13:30", "14:30", T)]]],
  ["02360501", "מבוא לבינה מלאכותית", "Intro to AI", 3, "02340247 ו-01040034", "2027-07-22", "2027-09-14",
    [[L(3, "10:30", "12:30", "הרצאה", "ד״ר נחום", "טאוב 7"), L(0, "16:30", "17:30", T)]]],
  ["02360756", "מערכות לומדות", "Machine Learning", 3.5, "01040034 ו-02340218", "2027-07-26", "2027-09-16",
    [[L(1, "14:30", "16:30", "הרצאה", "פרופ׳ גל", "טאוב 1"), L(2, "10:30", "11:30", T), L(4, "16:30", "17:30", B)], [L(4, "10:30", "12:30", "הרצאה", "פרופ׳ גל", "טאוב 1"), L(2, "10:30", "11:30", T)]]],
];
export function demoCatalog(en = localStorage.getItem("havruta.lang") === "en"): PlanCourse[] {
  return ROWS.map(([code, he, name, points, prereq, examA, examB, groups]) => ({
    code, name: en ? name : he, points, prereq, examA, examB, faculty: "",
    groups: groups.map((lessons, i) => ({ id: String((i + 1) * 10 + 1), lessons })),
  }));
}
/** The demo's starting basket: next semester's courses. */
export const DEMO_BASKET = ["02340247", "02340118", "01040034"];
