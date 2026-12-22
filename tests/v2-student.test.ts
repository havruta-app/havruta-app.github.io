import { describe, expect, it } from "vitest";
import type { Assignment, CourseSection, Discussion, Grade } from "../src/db/db";
import { isDeviceLocalKey } from "../src/db/db";
import { assignmentPrints, diffAssignments, diffDiscussions, diffEvents, diffSections, sectionKeys, mergeChanges, type Change } from "../src/moodle/diffEngine";
import { needOnExam, sensitivity, standing } from "../src/grades/calc";
import { groupsOf, quotaStatus } from "../src/grades/quota";
import { addDays, impact, mailto, serviceDays, staffMail, validPeriod } from "../src/miluim/dossier";
import type { DueItem } from "../src/reminders";

const sec = (modules: CourseSection["modules"], name = "שבוע 1"): CourseSection => ({ id: "s", courseId: "c", name, summary: "", modules });
const mod = (id: number, name: string, modname = "resource", files?: string[]) => ({ id, name, modname, files: files?.map((f) => ({ filename: f, fileurl: `https://m.example/${f}` })) });

describe("Moodle diff", () => {
  it("the first read is a baseline, an empty course that got its first item is not", () => {
    expect(diffSections("c", null, [sec([mod(1, "a")])])).toEqual([]); expect(diffSections("c", [], [sec([mod(1, "a")])])).toHaveLength(1);
    expect(diffAssignments("c", {}, [{ id: "c:1", name: "a", intro: "", duedate: 1 }])).toHaveLength(1);
  });
  it("ignores files listed under a page, and tells same-named files in subfolders apart", () => {
    const page = (files: string[]) => [sec([mod(1, "דף", "page", files)])];
    expect(diffSections("c", sectionKeys(page(["index.html"])), page(["index.html", "a.png"]))).toEqual([]);
    const f = (...paths: string[]) => [sec([{ ...mod(1, "x", "folder"), files: paths.map((filepath) => ({ filename: "ex.pdf", filepath, fileurl: "" })) }])];
    expect(new Set(diffSections("c", sectionKeys(f("/a/")), f("/a/", "/b/", "/c/")).map((c) => c.id)).size).toBe(2);
  });
  it("finds new files, files in folders, solutions and recordings", () => {
    const prev = [sec([mod(1, "הרצאה 1"), mod(2, "תרגולים", "folder", ["t1.pdf"])])];
    const next = [sec([mod(1, "הרצאה 1"), mod(2, "תרגולים", "folder", ["t1.pdf", "t2.pdf"]), mod(3, "פתרון גיליון 1"), { ...mod(4, "הקלטת הרצאה 1", "url"), url: "https://m.example/mod/url/view.php?id=4" }, mod(5, "חדש", "folder", ["x", "y"]), mod(6, "HW", "assign")])];
    expect(diffSections("c", sectionKeys(prev), next).map((c) => [c.kind, c.title])).toEqual([["file", "t2.pdf"], ["solution", "פתרון גיליון 1"], ["recording", "הקלטת הרצאה 1"], ["file", "חדש"]]);
  });
  it("reports a moved deadline and an edit, not a markup change", () => {
    const a = { id: "c:1", courseId: "c", assignId: 1, cmid: 1, name: "תרגיל 4", intro: "<p>פתרו 1</p>", duedate: 100 } as Assignment;
    expect(diffAssignments("c", assignmentPrints([a]), [{ ...a, intro: "<div>פתרו&nbsp;1</div>" }])).toEqual([]);
    const r = diffAssignments("c", assignmentPrints([a]), [{ ...a, duedate: 200, intro: "<p>פתרו 1 ו-2</p>" }]);
    expect(r.map((c) => c.kind)).toEqual(["deadline", "description"]); expect(r[0]).toMatchObject({ from: 100, to: 200 });
  });
  it("quiz dates and new messages", () => {
    const q = { id: "e", courseId: "c", name: "q", due: 5, modulename: "quiz" };
    expect(diffEvents([q], [{ ...q, due: 9 }])).toHaveLength(1);
    expect(diffEvents([{ ...q, modulename: "assign" }], [{ ...q, modulename: "assign", due: 9 }])).toHaveLength(0);
    const d = (id: string, created: number) => ({ id, courseId: "c", kind: "announcement", subject: id, created }) as Discussion;
    expect(diffDiscussions(50, [d("a", 50), d("old", 10), d("new", 60)]).map((c) => c.title)).toEqual(["new"]);
  });
  it("merges without duplicates and forgets old rows", () => {
    const c = (id: string, at: number): Change => ({ id, courseId: "c", kind: "file", title: id, href: "", at });
    const now = 1e12;
    expect(mergeChanges([c("a", now - 5), c("old", now - 90 * 86_400_000)], [c("a", now)], now)).toEqual([c("a", now - 5)]);
  });
});

const g = (itemId: number, raw: number | null, weight: number, x: Partial<Grade> = {}): Grade => ({ id: `c:${itemId}`, courseId: "c", itemId, name: `g${itemId}`, itemtype: "mod", itemmodule: "assign", iteminstance: itemId, weight, raw, min: 0, max: 100, ...x });
const exam = g(99, null, 0.7, { itemmodule: undefined, itemtype: "manual", name: "exam" });

describe("drop lowest K", () => {
  const rules = { "mod:assign": { dropLowest: 1 } };
  it("drops an explicit 0, keeps the group's weight, never counts an empty grade as 0", () => {
    const items = [g(1, 0, 0.1), g(2, 80, 0.1), g(3, 90, 0.1), exam];
    const s = standing(items, rules);
    expect([...s.dropped]).toEqual([1]); expect(s.soFar).toBeCloseTo(85); expect(s.gradedShare).toBeCloseTo(0.3);
    expect(standing([g(1, null, 0.1), g(2, 80, 0.1), exam], rules).soFar).toBe(80);
  });
  it("feeds the exam calculator and the sensitivity table", () => {
    const items = [g(1, 0, 0.15), g(2, 100, 0.15), exam];
    const base = { items, examItemId: 99, target: 65, assumeOthers: 80 };
    expect(needOnExam(base)!.required).toBeCloseTo((65 - 15) / 0.7);
    expect(needOnExam({ ...base, rules })!.required).toBeCloseTo((65 - 30) / 0.7);
    expect(sensitivity({ items, examItemId: 99, rules })!.cells[0][0].final).toBe(65);
  });
  it("in a projection the lowest may be one that isn't graded yet", () => {
    const items = [g(1, 90, 0.15), g(2, null, 0.15), exam];
    expect(needOnExam({ items, examItemId: 99, target: 90, assumeOthers: 50, rules })!.required).toBeCloseTo(90);
  });
  it("respects what Moodle already dropped, and never drops everything", () => {
    expect(standing([g(1, 10, 0, { moodleDropped: true }), g(2, 80, 0.3), g(3, 60, 0.3)], rules).dropped.size).toBe(0);
    expect([...standing([g(1, 100, 0), g(2, 20, 0.3), g(3, 80, 0.3)], rules).dropped]).toEqual([2]); // a practice item with no weight
    expect(standing([g(1, 50, 0.5), g(2, 80, 0.5)], { "mod:assign": { dropLowest: 5 } }).soFar).toBe(80);
  });
  it("uses Moodle categories when there are any", () => {
    const cat = g(50, null, 0.3, { itemtype: "category", iteminstance: 7, name: "תרגילים" });
    expect(groupsOf([cat, g(1, 1, 0.5, { categoryid: 7 }), g(2, 1, 0.5, { categoryid: 7 })]).map((x) => x.key)).toEqual(["cat:7"]);
  });
});

describe("submission quota", () => {
  const a = (id: number, status?: string, duedate = 2000) => ({ id: `c:${id}`, courseId: "c", assignId: id, cmid: id, name: "", intro: "", duedate, submissionStatus: status }) as Assignment;
  const st = (list: Assignment[], required: number, total: number | undefined = list.length) => quotaStatus([], list, { "mod:assign": { required, total } }, 1000)[0];
  it("counts, and says how many can be skipped", () => {
    expect(st([a(1, "submitted"), a(2, "graded"), a(3), a(4), a(5, "new", 500)], 3)).toMatchObject({ submitted: 2, open: 2, canSkip: 1, state: "ok" });
    expect(st([a(1, "submitted"), a(2)], 1).state).toBe("met");
    expect(st([a(1, "submitted"), a(2)], 2).state).toBe("tight");
    expect(st([a(1, undefined, 500), a(2)], 2).state).toBe("missed");
  });
  it("a requirement above what is published so far is not a failure", () => { expect(quotaStatus([], [a(1, "submitted"), a(2, "new", 500)], { "mod:assign": { required: 2 } }, 1000)[0].state).toBe("ok"); expect(st([a(1, "submitted"), a(2, "new", 500)], 2, 4)).toMatchObject({ state: "ok", canSkip: 1 }); });
  it("a grade of 0 on an unsubmitted assignment is not a submission", () => {
    expect(quotaStatus([g(1, 0, 0.5), g(2, 70, 0.5)], [a(1, "new", 500), a(2, "new", 500)], { "mod:assign": { required: 2, total: 2 } }, 1000)[0]).toMatchObject({ submitted: 1, state: "missed" });
  });
});

describe("miluim dossier", () => {
  const p = { id: "p", from: "2027-03-24", to: "2027-03-31" }; // crosses the switch to summer time (26.3)
  const slot = { id: "k", courseId: "c", title: "x", day: 3, start: "10:30", end: "12:30", kind: "lecture", source: "manual", updatedAt: 0 } as never;
  const due = (id: string, iso: string, x: Partial<DueItem> = {}): DueItem => ({ id, courseId: "c", courseName: "", name: id, due: new Date(`${iso}T23:59:00`).getTime() / 1000, kind: "assign", url: "", ...x });
  it("counts days across a clock change and merges overlaps", () => {
    expect(addDays("2027-03-25", 2)).toBe("2027-03-27");
    expect(serviceDays([p, { id: "q", from: "2027-03-30", to: "2027-04-01" }])).toBe(9);
    expect(validPeriod({ from: "2027-04-02", to: "2027-04-01" })).toBe(false);
  });
  it("lists missed lessons, deadlines and exams, with the recovery days", () => {
    const r = impact({ periods: [p], buffer: 7 }, [slot], [due("before", "2027-03-23"), due("in", "2027-03-28"), due("after", "2027-04-07"), due("late", "2027-04-08"), due("ex", "2027-04-02", { kind: "personal-exam" }),
      due("moved", "2027-05-01", { originalDue: new Date("2027-03-29T12:00:00").getTime() / 1000 })]);
    expect(r.missed.map((m) => m.date)).toEqual(["2027-03-24", "2027-03-31"]);
    expect(r.tasks.map((x) => x.id)).toEqual(["in", "after", "moved"]); expect(r.exams.map((x) => x.id)).toEqual(["ex"]);
  });
  it("never leaves the device", () => { expect(isDeviceLocalKey("miluim.dossier")).toBe(true); expect(isDeviceLocalKey("moodle.changes")).toBe(true); });
  it("writes a clear request, and a mail link nobody can hijack", () => {
    const m = staffMail({ lang: "he", staff: "ד״ר כהן", course: { fullname: "חדו״א", courseCode: "104" }, student: "נועה", periods: [p], tasks: [{ name: "תרגיל 4", due: 1.8e9 }], exams: [], ask: { extension: true, moedC: true }, days: 14 });
    for (const s of ["ד״ר כהן", "חדו״א (104)", "תרגיל 4", "14 ימים", "מועד ג׳", "3010"]) expect(m.body).toContain(s);
    const u = mailto(["a@b.ac.il", "x@y.z?bcc=evil@e.com", "bad"], "s\r\nBcc: e@e.com", "a&b\nc");
    expect(u).toBe("mailto:a@b.ac.il?subject=s%20Bcc%3A%20e%40e.com&body=a%26b%0D%0Ac");
  });
});
