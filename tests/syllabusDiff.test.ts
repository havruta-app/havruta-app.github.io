import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { staffOf } from "../src/courses/staff";
import { emailFits, matchStaff, nameTokens, normalizeStaffName } from "../src/courses/staffMatch";
import { db, getKV, setKV } from "../src/db/db";
import { cleanScheme, modelKey } from "../src/grades/scheme";
import { applySyllabus } from "../src/study/syllabusApply";
import { planSyllabus, readCurrent } from "../src/study/syllabusDiff";
import { parseSyllabus } from "../src/study/syllabusParse";

const now = new Date(2026, 9, 20);
/** As text comes out of a PDF: odd spacing, bidi marks, bullets, a table in cells. */
const HE = `הטכניון – מכון טכנולוגי לישראל
234218   מבני נתונים 1        סמסטר חורף תשפ״ז
סגל הקורס
מרצה אחראי:  פרופ׳ ישראל ישראלי , israel@cs.example.ac.il
שעות קבלה: יום ג׳ 14:00-15:00, חדר טאוב 512
מתרגלת אחראית: ד״ר נועה בן-דוד, noa.bd@campus.example.ac.il, שעות קבלה: ה׳ 10:30-11:30 בזום https://technion.zoom.us/j/123456
מתרגלים: יוסי לוי, מאיה שרון
הרכב הציון:
• מבחן סופי – 65%
• תרגילי בית (מגן) – 15%
• בוחן אמצע – 20% מגן
חובה להגיש 9 מתוך 11
ציון עובר מינימלי 55 במבחן
בוחן אמצע: 14.12.2026 בשעה 18:00
מועד א׳ : 12 בפברואר 2027
מועד ב׳
10/03/27
נושאי הקורס
1. מבוא וניתוח סיבוכיות
2. עצי חיפוש ועצי AVL
3.  טבלאות ערבול
• ערימות
ביבליוגרפיה
1. Cormen, Leiserson, Rivest, Stein. Introduction to Algorithms, 4th ed.
2. ש. שפירא, מבני נתונים, הוצאת מגנס
קישורים
אתר הקורס: https://webcourse.cs.example.ac.il/234218
Piazza https://piazza.com/example/winter2027/234218
`;
const EN = `CS 101 – Introduction to Computer Science
Instructor: Dr. Dana Cohen (dana.cohen@uni.example.edu)
Office hours: Tuesday 14:00-16:00, Room 512
TAs: Yossi Levi, yossi@uni.example.edu; Maya Sharon, maya@uni.example.edu
Grading policy
Homework 20%, midterm 25%, final exam 55%
Best 8 of 10 homework assignments count.
Students must obtain at least 60 in the exam to pass.
Midterm exam: December 14, 2026 at 18:00
Moed A: 12 Feb 2027
Course outline
Week 1 (20.10): Variables and types
Weeks 2-3: Control flow
Week 4: Holiday
Textbook: Think Python, Allen Downey
Course website: https://cs101.example.edu/
`;
const C = "acc:1", title = (x: string) => `מבחן מועד ${x}`;
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe("who is who", () => {
  it("strips titles, niqqud and punctuation", () => {
    for (const n of ["פרופ׳ ישראל ישראלי", "פרופסור ישראל ישראלי", "ד״ר ישראל ישראלי", "דר' ישראל  ישראלי", "מר ישראל ישראלי", 'ד"ר יִשְׂרָאֵל ישראלי', "מתרגל/ת: ישראל ישראלי", "מרצה: ישראל ישראלי"]) expect(normalizeStaffName(n)).toBe("ישראל ישראלי");
    expect(nameTokens("Prof. Dana Cohen, PhD")).toEqual(["dana", "cohen"]);
  });
  const list = [{ name: "ישראל ישראלי" }, { name: "Dana Cohen", email: "dcohen@x.ac.il" }, { name: "יוסי בן-דוד לוי" }];
  it("matches every way one person is written", () => {
    for (const n of ["ד״ר ישראל ישראלי", "ישראלי, ישראל", "Dr. Israel Israeli", "ד״ר ישראלי"]) expect(matchStaff({ name: n }, list).at, n).toBe(0);
    for (const n of ["Cohen, Dana", "פרופ׳ דנה כהן", "D. Cohen"]) expect(matchStaff({ name: n }, list).at, n).toBe(1);
    expect(matchStaff({ name: "יוסי לוי" }, list).at).toBe(2);
    expect(matchStaff({ name: "", email: "israel.israeli@x.ac.il" }, list).at).toBe(0);
    expect(emailFits("dcohen@x.il", ["דנה", "כהן"])).toBe(true);
  });
  it("a doubt is not a match", () => {
    for (const n of ["ישראל כהן", "דינה כהנא", "Dan Cohen-Levi", "מיכל רון"]) expect(matchStaff({ name: n }, list).at, n).toBe(-1);
    expect(matchStaff({ name: "ד״ר כהן" }, [{ name: "דנה כהן" }, { name: "רון כהן" }])).toEqual({ at: -1, unsure: true });
    expect(matchStaff({ name: "יוסי לוי", email: "a@x.il" }, [{ name: "יוסי בן-דוד לוי", email: "b@x.il" }]).at).toBe(-1);
  });
});

describe("messy syllabi", () => {
  it("Hebrew", () => {
    const d = parseSyllabus(HE, now);
    expect(d.weights.map((w) => [w.kind, w.pct, w.magen])).toEqual([["exam", 65, undefined], ["homework", 15, true], ["midterm", 20, true]]);
    expect(d.quotas).toEqual([{ kind: "homework", required: 9, total: 11 }]); expect(d.minExam).toBe(55);
    expect(d.exams).toEqual([{ term: "mid", date: "2026-12-14", time: "18:00" }, { term: "a", date: "2027-02-12" }, { term: "b", date: "2027-03-10" }]);
    expect(d.topics).toEqual(["מבוא וניתוח סיבוכיות", "עצי חיפוש ועצי AVL", "טבלאות ערבול", "ערימות"]);
    expect(d.staff).toEqual([
      { name: "פרופ׳ ישראל ישראלי", role: "מרצה", email: "israel@cs.example.ac.il", hours: "יום ג׳ 14:00-15:00", room: "טאוב 512" },
      { name: "ד״ר נועה בן-דוד", role: "מתרגל/ת", email: "noa.bd@campus.example.ac.il", hours: "ה׳ 10:30-11:30 בזום", zoom: "https://technion.zoom.us/j/123456" },
      { name: "יוסי לוי", role: "מתרגל/ת" }, { name: "מאיה שרון", role: "מתרגל/ת" }]);
    expect(d.books).toHaveLength(2); expect(d.links).toEqual([{ title: "אתר הקורס", url: "https://webcourse.cs.example.ac.il/234218" }, { title: "Piazza", url: "https://piazza.com/example/winter2027/234218" }]);
  });
  it("English", () => {
    const d = parseSyllabus(EN, now);
    expect(d.weights.map((w) => [w.kind, w.pct])).toEqual([["homework", 20], ["midterm", 25], ["exam", 55]]);
    expect(d.quotas).toEqual([{ kind: "homework", required: 8, total: 10 }]); expect(d.minExam).toBe(60);
    expect(d.exams).toEqual([{ term: "mid", date: "2026-12-14", time: "18:00" }, { term: "a", date: "2027-02-12" }]);
    expect(d.topics).toEqual(["Variables and types", "Control flow"]); expect(d.books).toEqual(["Think Python, Allen Downey"]);
    expect(d.staff).toEqual([{ name: "Dr. Dana Cohen", role: "Lecturer", email: "dana.cohen@uni.example.edu", hours: "Tuesday 14:00-16:00", room: "512" }, { name: "Yossi Levi", role: "TA", email: "yossi@uni.example.edu" }, { name: "Maya Sharon", role: "TA", email: "maya@uni.example.edu" }]);
    expect(d.links.map((l) => l.url)).toEqual(["https://cs101.example.edu/"]);
  });
  it("more ways to say it", () => {
    const q = (t: string) => parseSyllabus(t, now).quotas, s = (t: string) => parseSyllabus(t, now).staff;
    expect(q("תרגילי בית: 8 הטובים מתוך 10")).toEqual([{ kind: "homework", required: 8, total: 10 }]);
    expect(q("best 8 of 10")).toEqual([{ kind: "homework", required: 8, total: 10 }]);
    expect(q("יש לענות על 3 מתוך 5 שאלות")).toEqual([]);
    expect(parseSyllabus("נדרש ציון עובר 60 בתרגילי הבית", now)).toMatchObject({ minHomework: 60, minExam: undefined });
    expect(s("Cohen, Dana — dana@x.edu")[0]?.email).toBe("dana@x.edu");
    expect(s("מרצה: כהן, דנה")).toEqual([{ name: "דנה כהן", role: "מרצה" }]);
    expect(s("Lecturer\nDr. Dana Cohen\ndana@x.edu")).toEqual([{ name: "Dr. Dana Cohen", role: "Lecturer", email: "dana@x.edu" }]);
    expect(s("הרצאה: יום ג׳ 10:30-12:30, טאוב 1\nמבנה הקורס: שלוש שעות הרצאה\nהמרצה תפרסם הודעות באתר")).toEqual([]);
    expect(parseSyllabus("נושאי הקורס: גבולות, נגזרות, אינטגרלים", now).topics).toEqual(["גבולות", "נגזרות", "אינטגרלים"]);
  });
  it("stays fast on hostile text", () => {
    const t0 = performance.now();
    parseSyllabus([`מרצה: ${"א".repeat(390)}`, "ד״ר א ב, ".repeat(40), `${"a".repeat(60)}@x.il`, "חדר ".repeat(90), "יום ג׳ ".repeat(60)].join("\n").concat("\n").repeat(60), now);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe("the preview and the save", () => {
  const moodle = [{ name: "ישראל ישראלי", role: "מרצה" }, { name: "Noa Ben David", role: "מתרגל", email: "noa.bd@campus.example.ac.il" }];
  it("one lecturer stays one, and gains only what was missing", async () => {
    await setKV(`staff.contacts.${C}`, moodle);
    const d = parseSyllabus(HE, now), plan = planSyllabus(d, await readCurrent(C), +now);
    expect(plan.items.s0).toEqual({ state: "update", adds: ["email", "hours", "room"], who: "ישראל ישראלי" });
    expect(plan.items.s1).toEqual({ state: "update", adds: ["hours", "zoom"], who: "Noa Ben David" }); expect(plan.items.s2.state).toBe("new");
    await applySyllabus(C, d, title, +now);
    const staff = await staffOf(C);
    expect(staff.map((s) => s.name)).toEqual(["ישראל ישראלי", "Noa Ben David", "יוסי לוי", "מאיה שרון"]);
    expect(staff[0]).toMatchObject({ role: "מרצה", email: "israel@cs.example.ac.il", hours: "יום ג׳ 14:00-15:00", room: "טאוב 512" });
    expect(staff[1].role).toBe("מתרגל");
    expect((await getKV<unknown[]>(`staff.contacts.${C}`, []))).toEqual(moodle); // Moodle's own rows are untouched
  });
  it("heals a double saved by an older version", async () => {
    await setKV(`staff.contacts.${C}`, [moodle[0]]); await setKV(`staff.manual.${C}`, [{ name: "ד״ר ישראל ישראלי", email: "israel@cs.example.ac.il" }]);
    expect(await staffOf(C)).toEqual([{ name: "ישראל ישראלי", role: "מרצה", email: "israel@cs.example.ac.il" }]);
  });
  it("scanning again offers nothing and adds nothing", async () => {
    await setKV(`staff.contacts.${C}`, moodle);
    const d = parseSyllabus(HE, now); await applySyllabus(C, d, title, +now);
    const before = JSON.stringify((await db.plannerItems.toArray()).map((p) => [p.id, p.due]));
    expect(Object.values(planSyllabus(d, await readCurrent(C), +now).items).filter((x) => x.state !== "same")).toEqual([]);
    await applySyllabus(C, d, title, +now);
    expect(JSON.stringify((await db.plannerItems.toArray()).map((p) => [p.id, p.due]))).toBe(before);
    expect((await getKV<{ custom: unknown[] }>(`syllabus.${C}`, { custom: [] })).custom).toHaveLength(4);
    expect(await staffOf(C)).toHaveLength(4); expect(await getKV(`course.books.${C}`, [])).toHaveLength(2); expect(await getKV(`course.links.${C}`, [])).toHaveLength(2);
  });
  it("sets the calculator, keeps typed grades and says what changes", async () => {
    await setKV(modelKey(C), { v: 1, components: [{ id: "homework", kind: "homework", weight: 20, rule: "protective", source: "manual", manualScore: 91 }, { id: "project", kind: "project", weight: 10, rule: "mandatory", source: "moodle" }], finalExam: { sittings: { moedA: 80 }, sittingPolicy: "last" } });
    const d = parseSyllabus(HE, now), plan = planSyllabus(d, await readCurrent(C), +now);
    expect([plan.items.w0, plan.items.w1.was, plan.items.w2.state, plan.items.min.state, plan.gone]).toEqual([{ state: "update", was: { pct: 70 } }, { pct: 20, magen: true }, "new", "new", ["project"]]);
    await applySyllabus(C, d, title, +now);
    const m = cleanScheme(await getKV(modelKey(C), null))!;
    expect(m.components.map((c) => [c.kind, c.weight, c.rule, c.manualScore])).toEqual([["homework", 15, "protective", 91], ["midterm", 20, "protective", undefined]]);
    expect(m.finalExam).toEqual({ sittings: { moedA: 80 }, sittingPolicy: "last", minExamGrade: 55 });
    expect(await getKV(`grades.quota.${C}`, {})).toEqual({ "mod:assign": { required: 9, total: 11 } });
  });
  it("an exam that is in the calendar gets no twin", async () => {
    const at = (s: string) => Math.floor(new Date(s).getTime() / 1000), row = (id: string, t: string, due: number) => ({ id, title: t, courseId: C, kind: "exam", due, allDay: false, checklist: [], status: "todo", updatedAt: 1 }) as never;
    await db.plannerItems.bulkPut([row("x", "מבני נתונים – מועד א׳", at("2027-02-12T09:00")), row("y", "מבחן מועד ב", at("2027-03-14T09:00")), row("z", "Midterm", at("2026-12-14T18:00"))]);
    const d = parseSyllabus(HE, now), plan = planSyllabus(d, await readCurrent(C), +now);
    expect([plan.items.e0.state, plan.items.e1.state, plan.items.e2]).toEqual(["same", "same", { state: "update", was: { date: "2027-03-14", time: "09:00" }, off: true }]);
    await applySyllabus(C, { ...d, exams: [d.exams[2]] }, title, +now);
    const all = await db.plannerItems.toArray(); expect(all).toHaveLength(3);
    expect(new Date(all.find((p) => p.id === "y")!.due * 1000).getMonth()).toBe(2); expect(new Date(all.find((p) => p.id === "y")!.due * 1000).getDate()).toBe(10);
  });
  it("skips topics and links Moodle already has, and past exams start unticked", async () => {
    await db.sections.put({ id: `${C}:1`, courseId: C, name: "שבוע 3: טבלאות ערבול", summary: "", modules: [{ id: 1, name: "Piazza", modname: "url", url: "https://m/1", files: [{ filename: "p", fileurl: "https://www.piazza.com/example/winter2027/234218/" }] }] });
    const d = parseSyllabus(HE, now), plan = planSyllabus(d, await readCurrent(C), new Date(2027, 1, 20).getTime());
    expect([plan.items.t2.state, plan.items.t1.state, plan.items.l1.state, plan.items.l0.state]).toEqual(["same", "new", "same", "new"]);
    expect([plan.items.e1.off, plan.items.e2.off]).toEqual([true, undefined]);
  });
});
