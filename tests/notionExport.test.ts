import { describe, expect, it } from "vitest";
import { forNotion, isoDay, notionCsv, notionRows, type NotionSource } from "../src/utils/notionExport";
import { notebookLabel, notebookUrl } from "../src/courses/notebook";
import { mergeCoursePrefs } from "../src/db/snapshot";
import { parseCsv } from "../src/lib/csv";

const at = (y: number, m: number, d: number, h = 23, min = 59) => new Date(y, m - 1, d, h, min).getTime() / 1000;
(globalThis as { location?: unknown }).location ??= { href: "https://h.example/", origin: "https://h.example", pathname: "/", hash: "" };
const now = at(2026, 12, 1) * 1000;
const course = (id: string, o = {}) => ({ id, accountId: "a", moodleId: 7, shortname: id, fullname: `קורס ${id}`, courseHash: "", lastSync: 0, semester: "2026a", ...o });
const assign = (id: number, o = {}) => ({ id: `c:${id}`, courseId: "c", assignId: id, cmid: 100 + id, name: `תרגיל ${id}`, intro: "", duedate: at(2026, 12, 10), ...o });
const src = (o: Partial<NotionSource> = {}): NotionSource => ({ items: [], assignments: [], grades: [], courses: [course("c"), course("staff", { role: "staff" })] as never, accounts: [{ id: "a", siteUrl: "https://moodle.example.ac.il" }], overrides: {}, ...o });
const moved = { id: "c:1", courseId: "c", courseName: "קורס c", name: "תרגיל 1", due: at(2026, 12, 20), originalDue: at(2026, 12, 10), overrideReason: "miluim" as const, kind: "assign", url: "#/x" };

describe("Notion database CSV", () => {
  it("writes local days as YYYY-MM-DD", () => {
    expect(isoDay(at(2026, 1, 5, 0, 5))).toBe("2026-01-05"); expect(isoDay(at(2026, 1, 5, 23, 59))).toBe("2026-01-05"); expect(isoDay(undefined)).toBe("");
  });
  it("uses personal dates by default and never says why", () => {
    const s = src({ items: [moved], assignments: [assign(1)] as never, overrides: { "c:1": { customDue: moved.due, originalDue: moved.originalDue, reason: "miluim", note: "צו 8 חסוי", updatedAt: 1 } } });
    const csv = (p: boolean) => notionCsv(notionRows(s, { personalDates: p, grades: true, now }), "he", (k) => k);
    expect(csv(true)).toContain("2026-12-20"); expect(csv(false)).toContain("2026-12-10"); expect(csv(false)).not.toContain("2026-12-20");
    for (const p of [true, false]) { expect(csv(p)).not.toMatch(/miluim|מילואים|מחלה|medical|extension|צו 8|חסוי/); expect(parseCsv(csv(p))).toHaveLength(2); }
  });
  it("opens in Excel and Notion: BOM, quotes, no formulas, numbers as numbers", () => {
    const rows = [{ name: '=HYPERLINK("http://x")', course: 'a, "b"\nc', type: "homework" as const, due: at(2026, 12, 3), status: "graded" as const, grade: 92.5, weight: 10, link: "https://x.y/z" }];
    const he = notionCsv(rows, "he", (k) => k), en = notionCsv(rows, "en-US", (k) => k);
    expect(he.startsWith("\uFEFFמשימה,קורס,סוג,תאריך יעד,סטטוס,ציון,משקל,קישור\r\n")).toBe(true);
    expect(en.startsWith("\uFEFFName,Course,Type,Due Date,Status,Grade,Weight,Link\r\n")).toBe(true);
    expect(he).toContain(`"'=HYPERLINK(""http://x"")","a, ""b""\nc",type.homework,2026-12-03,status.graded,92.5,10,https://x.y/z`);
  });
  it("matches grades to their assignment, keeps submitted work, drops courses I teach", () => {
    const grade = (o: object) => ({ id: "g", courseId: "c", itemId: 1, name: "x", itemtype: "mod", min: 0, max: 50, raw: 45, weight: 0.05, ...o });
    const s = src({ assignments: [assign(1, { submissionStatus: "submitted" }), assign(2, { submissionStatus: "submitted" }), assign(3, { courseId: "staff", id: "staff:3" }), assign(4, { duedate: 0 })] as never,
      grades: [grade({ itemmodule: "assign", iteminstance: 1 }), grade({ id: "g2", name: "מבחן מועד א", itemmodule: "quiz", raw: null }), grade({ id: "g3", itemtype: "course" })] as never });
    const rows = notionRows(s, { personalDates: true, grades: true, now });
    expect(rows.map((r) => [r.name, r.type, r.status, r.grade, r.weight])).toEqual([["תרגיל 1", "homework", "graded", 90, 5], ["תרגיל 2", "homework", "done", undefined, undefined], ["מבחן מועד א", "exam", "open", undefined, 5], ["תרגיל 4", "homework", "open", undefined, undefined]]);
    expect(rows[0].link).toBe("https://moodle.example.ac.il/course/view.php?id=7#module-101");
    const bare = notionRows(s, { personalDates: true, grades: false, now });
    expect(bare[0].status).toBe("done"); expect(bare).toHaveLength(3); expect(bare.every((r) => r.grade === undefined && r.weight === undefined)).toBe(true);
  });
  it("never writes classes to catch up on, which show when someone served", () => {
    const it = (id: string) => ({ id: `plan:${id}`, courseId: "c", courseName: "קורס c", name: "השלמה: הרצאה (3.11)", due: at(2026, 12, 5), kind: "external", url: "#/x", personal: { id, kind: "homework" as const, done: false } });
    expect(notionRows(src({ items: [it("catchup:1"), it("own")] }), { personalDates: false, grades: false, now })).toHaveLength(1);
  });
  it("one row for a quiz and its grade, the weight in the whole course, and no guess about old work", () => {
    const quiz = { id: "a:event:5", courseId: "c", courseName: "קורס c", name: "בוחן 1", due: at(2026, 11, 1), kind: "quiz", url: "#/x" };
    const g = (o: object) => ({ courseId: "c", min: 0, max: 100, name: "x", ...o });
    const s = src({ items: [quiz], events: [{ id: quiz.id, courseId: "c", modulename: "quiz", instance: 9 }], assignments: [assign(1, { duedate: at(2026, 10, 1) }), assign(2, { duedate: at(2024, 10, 1) }), assign(3, { duedate: at(2026, 11, 20), submissionStatus: "new" })] as never,
      grades: [g({ id: "top", itemId: 1, itemtype: "course", iteminstance: 1 }), g({ id: "cat", itemId: 2, itemtype: "category", iteminstance: 2, categoryid: 1, weight: 0.2 }),
        g({ id: "q", itemId: 3, itemtype: "mod", itemmodule: "quiz", iteminstance: 9, categoryid: 2, weight: 0.1, raw: 80 }), g({ id: "old", itemId: 4, itemtype: "mod", itemmodule: "assign", iteminstance: 2, categoryid: 1, weight: 0, raw: 70 })] as never });
    const rows = notionRows(s, { personalDates: true, grades: true, now });
    expect(rows.map((r) => [r.name, r.status, r.grade, r.weight])).toEqual([["תרגיל 1", undefined, undefined, undefined], ["בוחן 1", "graded", 80, 2], ["תרגיל 3", "late", undefined, undefined]]);
  });
});

describe("copy for Notion", () => {
  it("cleans our marks, leaves code and formulas alone", () => {
    const md = "ראו [[עצי חיפוש|עצים]] ו-[[BFS]]\n\n> [!toggle]- מה הגובה?\n> $O(\\log n)$\n\nגובה {{c1::לוגריתמי::רמז}} `a[[0]]` $x_{[[1]]}$\n\n```py\na[[1]] = {{c1::x}}\n```";
    const out = forNotion("עצים", md);
    expect(out).toBe("# עצים\n\nראו עצים ו-BFS\n\n> **מה הגובה?**\n>\n> $O(\\log n)$\n\nגובה לוגריתמי `a[[0]]` $x_{[[1]]}$\n\n```py\na[[1]] = {{c1::x}}\n```\n");
  });
  it("hidden words around formulas and code, prices, bold in a title", () => {
    expect(forNotion("", "{{c1::$O(\\log n)$}} {{c2::`malloc`}} costs $5 see [[Foo]] and $6\n> [!note] a **b** c")).toBe("$O(\\log n)$ `malloc` costs $5 see Foo and $6\n> **a b c**\n>\n");
  });
  it("stays quick on hostile text", () => { const t = Date.now(); forNotion("", "[[".repeat(50_000) + "$`".repeat(50_000) + "{{c1::".repeat(20_000)); expect(Date.now() - t).toBeLessThan(1500); });
});

describe("a notebook link per course", () => {
  it("only https, with a name that fits the site", () => {
    expect(notebookUrl("https://www.notion.so/My-Page-123")).toBe("https://www.notion.so/My-Page-123");
    expect(notebookUrl(" notion.site/abc ")).toBe("https://notion.site/abc");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "http://notion.so/x", "ftp://a.b", "", "שלום", "https://user:pw@evil.com/", "//evil.com", undefined]) expect(notebookUrl(bad)).toBeUndefined();
    expect(notebookLabel("https://team.notion.site/x")).toBe("Notion"); expect(notebookLabel("https://notnotion.so.evil.com")).toBeUndefined();
  });
});

describe("course settings from two devices", () => {
  it("keeps a link added here when another course was changed there, and lets clearing win", () => {
    const here = { a: { externalNotebookUrl: "https://notion.so/x", at: 5 }, c: { alias: "ישן" }, d: { alias: "א", at: 3 } }, there = { b: { hidden: true, at: 9 }, d: { at: 8 } };
    expect(mergeCoursePrefs<object>(here, there)).toEqual({ a: here.a, b: there.b, d: { at: 8 } });
  });
});
