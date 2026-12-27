import { describe, expect, it } from "vitest";
import { formatTime, jumpUrl, mergeMarks, parseTime, publicUrl, watchProgress } from "../src/study/chapters";
import { cleanDraft, parseAiDraft, parseSyllabus } from "../src/study/syllabusParse";
import { appealText, elapsed, isHoliday } from "../src/grades/appeal";
import { linksOf, markSubmitted, newLink, newTask, submittedBy, tasksOf } from "../src/social/partner";
import { cleanCard, mergeBoard } from "../src/social/kanban";

describe("recording chapters", () => {
  it("reads and writes times", () => {
    expect([parseTime("24:15"), parseTime("[51:00]"), parseTime("1:02:03"), parseTime("90:00"), parseTime("7")]).toEqual([1455, 3060, 3723, 5400, 420]);
    expect([parseTime("abc"), parseTime("1:75:00"), parseTime("")]).toEqual([null, null, null]);
    expect([formatTime(1455), formatTime(3723), formatTime(5)]).toEqual(["24:15", "1:02:03", "00:05"]);
  });
  it("jumps where the player supports it", () => {
    expect(jumpUrl("https://www.youtube.com/watch?v=abc", 90)).toBe("https://www.youtube.com/watch?v=abc&t=90");
    expect(jumpUrl("https://youtu.be/abc?t=3", 90)).toBe("https://youtu.be/abc?t=90");
    expect(jumpUrl("https://uni.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=1", 61)).toContain("id=1&start=61");
    expect(jumpUrl("https://moodle.x.ac.il/mod/lti/view.php?id=3", 61)).toBeNull();
    expect(jumpUrl("javascript:alert(1)", 1)).toBeNull();
    expect(jumpUrl("https://evil-panopto.com/Viewer.aspx", 1)).toBeNull();
  });
  it("never shares tokens or http links", () => {
    expect(publicUrl("https://x.ac.il/f.mp4?token=abc&id=4")).toBe("https://x.ac.il/f.mp4?id=4");
    expect(publicUrl("http://x.ac.il/a")).toBeUndefined(); expect(publicUrl("https://u:p@x.ac.il/a")).toBeUndefined();
  });
  it("drops personal sign-ins from shared links", () => {
    for (const u of ["https://cdnapisec.kaltura.com/x?ks=S", "https://x.com/v#access_token=S", "https://x.com/v?jwt=S&ticket=S&X-Amz-Credential=S&Policy=S"]) expect(publicUrl(u)).not.toContain("S");
    expect(publicUrl("https://m.ac.il/tokenpluginfile.php/S/1/v.mp4")).toBeUndefined();
  });
  it("an import never pushes out my own chapters", () => {
    const m = (t: number, title: string) => ({ id: title, t, title });
    const mine = Array.from({ length: 60 }, (_, i) => m(1000 + i, `mine${i}`)), add = Array.from({ length: 60 }, (_, i) => m(i, `new${i}`));
    const out = mergeMarks(mine, add); expect(out).toHaveLength(100); expect(out.filter((x) => x.title.startsWith("mine"))).toHaveLength(60);
  });
  it("merges chapters without duplicates and counts progress", () => {
    const m = (t: number, title: string, note?: string) => ({ id: `${t}`, t, title, note });
    expect(mergeMarks([m(5, "A", "private")], [m(5, "a"), m(1, "B")]).map((x) => [x.t, x.note])).toEqual([[1, undefined], [5, "private"]]);
    expect(watchProgress(["a", "b", "c"], { a: { s: "done", marks: [] }, z: { s: "done", marks: [] } })).toEqual({ done: 1, total: 3, pct: 33 });
  });
});

describe("syllabus scan", () => {
  const now = new Date(2026, 9, 20);
  const he = parseSyllabus(`מבני נתונים 234218
מרצה: פרופ׳ דנה כהן, dana@cs.example.ac.il
הרכב הציון:
מבחן סופי 70%
תרגילי בית - 20% (מגן)
מעבדות 10%
יש להגיש 9 מתוך 11 התרגילים.
ציון עובר בבחינה: 55
נוכחות חובה ב-80% מהתרגולים
מועד א׳: 12.2.2027 בשעה 09:00, מועד ב׳: 10/03/27
נושאי הקורס:
1. עצי AVL
2. טבלאות ערבול
ביבליוגרפיה:
Cormen, Introduction to Algorithms`, now);
  it("reads a Hebrew syllabus", () => {
    expect(he.weights.map((w) => [w.kind, w.pct])).toEqual([["exam", 70], ["homework", 20], ["lab", 10]]);
    expect(he.magen).toBe(true); expect(he.minExam).toBe(55);
    expect(he.quotas).toEqual([{ kind: "homework", required: 9, total: 11 }]);
    expect(he.exams).toEqual([{ term: "a", date: "2027-02-12", time: "09:00" }, { term: "b", date: "2027-03-10" }]);
    expect(he.topics).toEqual(["עצי AVL", "טבלאות ערבול"]);
    expect(he.staff).toEqual([{ email: "dana@cs.example.ac.il", name: "פרופ׳ דנה כהן", role: "מרצה" }]);
  });
  it("reads an English one, with the number first", () => {
    const d = parseSyllabus("Grading: 60% final exam, 25% homework assignments, 15% midterm\nThe best 8 homework grades count.\nWeek 1: Limits and continuity\nWeek 2 - Derivatives\nMoed A 3.2", now);
    expect(d.weights.map((w) => [w.kind, w.pct])).toEqual([["exam", 60], ["homework", 25], ["midterm", 15]]);
    expect(d.quotas).toEqual([{ kind: "homework", required: 8 }]);
    expect(d.topics).toEqual(["Limits and continuity", "Derivatives"]);
    expect(d.exams).toEqual([{ term: "a", date: "2027-02-03" }]);
  });
  it("reads other Hebrew forms", () => {
    expect(parseSyllabus("30% תרגילי בית, 70% בחינה", now).weights.map((w) => [w.kind, w.pct])).toEqual([["homework", 30], ["exam", 70]]);
    expect(parseSyllabus("ייחשבו ה-8 הגבוהים מבין תרגילי הבית", now).quotas).toEqual([{ kind: "homework", required: 8 }]);
    expect(parseSyllabus("שני התרגילים הנמוכים יושמטו", now).quotas).toEqual([{ kind: "homework", dropLowest: 2 }]);
    expect(parseSyllabus("אין מגן בקורס", now).magen).toBe(false);
    expect(parseSyllabus("מועד א׳: 31.2.2027", now).exams).toEqual([]);
  });
  it("reads tables, headings and conditions as real syllabi write them", () => {
    const w = (t: string) => parseSyllabus(t, now).weights.map((x) => [x.kind, x.pct]), q = (t: string) => parseSyllabus(t, now).quotas;
    expect(w("מטלות\n30%\nבחינה\n70%")).toEqual([["homework", 30], ["exam", 70]]);
    expect(w("70%\nבחינה\n30%\nמטלות")).toEqual([["exam", 70], ["homework", 30]]);
    expect(w("Final grade: 25% homework, 25% midterm, 50% final exam")).toEqual([["homework", 25], ["midterm", 25], ["exam", 50]]);
    expect(w("יש להגיש לפחות 80% מתרגילי הבית. משקל התרגילים 20% ומשקל הבחינה 80%")).toEqual([["homework", 20], ["exam", 80]]);
    expect(w("הגשת 80% מהתרגילים היא תנאי\nאיחור בתרגיל: הורדה של 10%\nHomework: 10% penalty per day")).toEqual([]);
    expect(parseSyllabus("מועד א' 2027-02-10", now).exams).toEqual([{ term: "a", date: "2027-02-10" }]);
    expect(q("25% Homework (best 9 of 11), 25% Midterm, 50% exam")).toEqual([{ kind: "homework", required: 9, total: 11 }]);
    expect(q("exam: 1 of 3 questions; quizzes: 4 of 5 best")).toEqual([{ kind: "quiz", required: 4, total: 5 }]);
    expect(q("תרגילי בית - 20% (9/11)")).toEqual([{ kind: "homework", required: 9, total: 11 }]);
    expect(q("תרגילי בית: 9/11 ייחשבו")).toEqual([{ kind: "homework", required: 9, total: 11 }]);
    expect(q("הגשת תרגיל 3 עד 9/11")).toEqual([]);
    expect(parseSyllabus("ציון עובר בקורס 60, ציון עובר בבחינה 55", now).minExam).toBe(55);
  });
  it("bounds whatever an AI answers", () => {
    const d = parseAiDraft('Sure! {"weights":[{"name":"Exam","kind":"exam","pct":70},{"name":"x","pct":900}],"magen":"yes","minExam":null,"exams":[{"term":"a","date":"2027-02-30"}],"topics":["<img src=x onerror=1>",5],"emails":[{"email":"javascript:1"}]}')!;
    expect(d.weights).toHaveLength(1); expect(d.magen).toBe(false); expect(d.minExam).toBeUndefined(); expect(d.exams).toEqual([]); expect(d.staff).toEqual([]);
    expect(parseAiDraft("no json")).toBeNull(); expect(cleanDraft(null).weights).toEqual([]);
  });
  it("stays fast on hostile text", () => {
    const t0 = performance.now(); parseSyllabus(`${"תרגיל 9 ".repeat(20_000)}\n${("ציון ה".repeat(90) + "\n").repeat(300)}`, now);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe("after the exam", () => {
  it("counts calendar and business days", () => {
    const exam = new Date(2027, 1, 7, 9).getTime(), now = new Date(2027, 1, 16, 8).getTime(); // Sunday to Tuesday
    expect(elapsed(exam, now, { mode: "calendar", days: 14 })).toMatchObject({ passed: 9, total: 14, over: false });
    expect(elapsed(exam, now, { mode: "business", days: 10 })).toMatchObject({ passed: 7, over: false });
    expect(elapsed(exam, new Date(2027, 2, 1).getTime(), { mode: "calendar", days: 14 }).over).toBe(true);
  });
  it("knows the holidays", () => {
    expect(isHoliday(new Date(2026, 8, 21, 12))).toBe(true); // Yom Kippur 2026
    expect(isHoliday(new Date(2027, 3, 22, 12))).toBe(true); // Passover 2027
    expect(isHoliday(new Date(2027, 1, 7, 12))).toBe(false);
  });
  it("writes a factual appeal", () => {
    const p = [{ q: "3ב", got: "4", want: "10", reason: "solution" as const, why: "הוכחה\nבאינדוקציה" }];
    const he = appealText({ lang: "he", course: "חדו״א 2", item: "מועד א׳", student: "דני", points: p });
    expect(he.body).toContain("ניקוד שהתקבל: 4 · ניקוד מבוקש: 10"); expect(he.body).toContain("נימוק: הוכחה באינדוקציה");
    expect(appealText({ lang: "en", course: "Calc", item: "Moed A", student: "", points: p }).body).toContain("valid alternative solution");
  });
});

describe("partner mode", () => {
  it("keeps both partners' edits and says who submitted", () => {
    const task = newTask("שאלה 1", "a", 10, "0001");
    const mine = markSubmitted({}, "דני", "a", 5_000), undo = markSubmitted({ submitted: mine }, "", "b", 6_000, false);
    expect(submittedBy(mergeBoard({}, [mine]))).toEqual({ name: "דני", at: 5 });
    expect(submittedBy(mergeBoard(mergeBoard({}, [undo]), [mine]))).toBeNull();
    const board = mergeBoard({}, [task, mine]);
    expect(tasksOf(board).map((c) => c.title.v)).toEqual(["שאלה 1"]);
    expect(cleanCard(JSON.parse(JSON.stringify(mine)))).toEqual(mine);
  });
  it("accepts only https workspace links", () => {
    const l = newLink("www.overleaf.com/project/1", "a", 1, "0001")!;
    expect([l.title.v, l.link.v]).toEqual(["Overleaf", "https://www.overleaf.com/project/1"]);
    expect(linksOf({ [l.id]: l })).toHaveLength(1);
    expect([newLink("javascript:alert(1)", "a", 1), newLink("http://x.com", "a", 1), newLink("hello", "a", 1)]).toEqual([null, null, null]);
  });
});
