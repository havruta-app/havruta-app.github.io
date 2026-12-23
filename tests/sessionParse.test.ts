// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import * as F from "./fixtures/moodlePages";
import { cleanHtml, fromState, parseAssignments, parseBlocks, parseCoursePage, parseCourses, parseDiscussions, parseFolder, parseForums, parseGrades, parsePage, parsePosts, parseUpcoming, readDate, readNumber, viewable } from "../src/moodle/sessionAdapter";
import { panoptoFromBlocks } from "../src/moodle/recordings";

const S = F.SITE;
const sec = (y: number, m: number, d: number, h = 0, min = 0) => Math.floor(new Date(y, m, d, h, min).getTime() / 1000);
const NASTY = /onerror|<script|javascript:|alert\(/i;

describe("Moodle pages read in session mode", () => {
  it("finds the courses, once each, by their full names", () => {
    const list = parseCourses(parsePage(F.home()), `${S}/my/`);
    expect(list.map((c) => [c.id, c.fullname, c.shortname])).toEqual([[7, "מבוא לכלכלה 2025", "מבוא לכלכלה 2025"], [11, "סטטיסטיקה א'", "STAT-11"]]);
  });
  it("reads a Moodle 4 course page", () => {
    const c = parseCoursePage(parsePage(F.course4), `${S}/course/view.php?id=7`, S);
    expect(c.map((s) => [s.id, s.name, s.modules.length])).toEqual([[100, "כללי", 1], [101, "שבוע 1", 4]]);
    expect(c[0].summary).not.toMatch(NASTY);
    expect(c[0].modules[0]).toMatchObject({ id: 501, name: "לוח הודעות", modname: "forum" });
    const [file, fold, work, lti] = c[1].modules;
    expect(file.contents).toEqual([{ filename: "הרצאה 1.pdf", fileurl: `${S}/mod/resource/view.php?id=502&redirect=1` }]);
    expect(fold.modname).toBe("folder");
    expect(work).toMatchObject({ modname: "assign", visible: 0, availabilityinfo: "זמין מ-3 בנובמבר" });
    expect(lti).toMatchObject({ modname: "lti", name: "הקלטות Panopto" });
  });
  it("reads a Moodle 3 course page", () => {
    const c = parseCoursePage(parsePage(F.course3), `${S}/course/view.php?id=7`, S);
    expect(c.map((s) => [s.id, s.name])).toEqual([[0, "General"], [1, "Week 1"]]);
    expect(c[0].modules[0]).toMatchObject({ id: 31, modname: "url", name: "Zoom room", description: "<p>Every Sunday</p>" });
    expect(c[0].modules[1]).toMatchObject({ id: 32, modname: "label", name: "Read before class" });
    expect(c[1].modules[0].contents![0].filename).toBe("Slides 1.pptx");
  });
  it("reads Moodle's own course list", () => {
    const c = fromState(JSON.stringify({ section: [{ id: "5", title: "A &amp; B", cmlist: ["9", "10"] }], cm: [{ id: "9", name: "x.pdf", module: "resource", url: `${S}/mod/resource/view.php?id=9` }, { id: "10", name: "y", module: "page", url: "javascript:alert(1)" }] }), S);
    expect(c[0]).toMatchObject({ id: 5, name: "A & B" });
    expect(c[0].modules[0].contents![0].fileurl).toContain("id=9&redirect=1");
    expect(c[0].modules[1].url).toBeUndefined();
    expect(fromState("nonsense", S)).toEqual([]);
  });
  it("lists a folder with its inner folders, for viewing rather than saving", () => {
    expect(parseFolder(parsePage(F.folder), S)).toEqual([
      { filename: "תרגיל 1.pdf", fileurl: `${S}/pluginfile.php/900/mod_folder/content/0/%D7%AA%D7%A8%D7%92%D7%99%D7%9C%201.pdf`, filepath: "/" },
      { filename: "one.docx", fileurl: `${S}/pluginfile.php/900/mod_folder/content/0/sol/one.docx`, filepath: "/sol/" },
    ]);
    expect(viewable(`${S}/pluginfile.php/1/a.pdf?forcedownload=1&x=2`)).toBe(`${S}/pluginfile.php/1/a.pdf?x=2`);
  });
  it("reads grades without weights or percentages", () => {
    const g = parseGrades(parsePage(F.grades), S);
    expect(g.map((x) => [x.id, x.itemname, x.itemtype, x.graderaw, x.grademax, x.cmid])).toEqual([
      [71, "מטלה 1", "mod", 92.5, 100, 504], [72, "בוחן אמצע", "manual", null, 20, undefined], [70, 'סה"כ בקורס', "course", 92.5, 100, undefined]]);
    expect(g[0].feedback).toContain("יפה מאוד");
    expect(g[0].feedback).not.toMatch(NASTY);
    expect(g[0].weightraw).toBeUndefined();
    expect(g[1].feedback).toBeUndefined();
  });
  it("reads weight, rank and average when they are shown, and a decimal comma", () => {
    expect(parseGrades(parsePage(F.grades4), S)[0]).toMatchObject({ graderaw: 17, grademax: 20, weightraw: 0.25, percentageformatted: "85.00 %", rank: 3, numusers: 40, averageformatted: "14.20", itemmodule: "quiz" });
    expect(parseGrades(parsePage("<table></table>"), S)).toEqual([]);
    expect([readNumber("1,234.50"), readNumber("85,5 %"), readNumber("-"), readNumber("\u200e92")]).toEqual([1234.5, 85.5, null, 92]);
  });
  it("reads assignments, their dates and what was handed in", () => {
    expect(parseAssignments(parsePage(F.assigns), `${S}/mod/assign/index.php?id=7`)).toEqual([
      { cmid: 504, name: "מטלה 1", due: sec(2028, 10, 23, 23, 59), state: "submitted" }, { cmid: 507, name: "מטלה 2", due: 0 }]);
  });
  it("understands dates in Hebrew and English", () => {
    expect(readDate("Thursday, 23 November 2028, 11:59 PM")).toBe(sec(2028, 10, 23, 23, 59));
    expect(readDate("יום ראשון, 5 מרץ 2028, 08:30")).toBe(sec(2028, 2, 5, 8, 30));
    expect(readDate("23/11/28, 12:05")).toBe(sec(2028, 10, 23, 12, 5));
    expect([readDate("-"), readDate("31/02/2028"), readDate("אין תאריך")]).toEqual([0, 0, 0]);
  });
  it("reads upcoming events, forums, discussions and posts", () => {
    expect(parseUpcoming(parsePage(F.upcoming(1860000000)), S)).toEqual([{ id: 88, name: "מטלה 1 יעד הגשה", timesort: 1860000000, course: { id: 7 }, url: `${S}/mod/assign/view.php?id=504&action=editsubmission`, modulename: "assign", instance: 504 }]);
    expect(parseForums(parsePage(F.forums), `${S}/mod/forum/index.php?id=7`, 7)).toEqual([{ id: 21, course: 7, name: "לוח הודעות", type: "news" }, { id: 22, course: 7, name: "שאלות על התרגילים", type: "general" }]);
    expect(parseDiscussions(parsePage(F.discussions), S)[0]).toMatchObject({ discussion: 301, name: "המבחן נדחה", userfullname: 'ד"ר דוגמה', created: 1762000000, timemodified: 1762086400, numreplies: 2 });
    const p = parsePosts(parsePage(F.posts), S);
    expect(p.map((x) => [x.id, x.parentid])).toEqual([[900, 0], [901, 900]]);
    expect(p[0].message).toContain("המבחן נדחה בשבוע");
    expect(p[0].message).not.toMatch(/steal|javascript:/);
  });
  it("finds the Panopto block", () => {
    const b = parseBlocks(parsePage(F.course4), S);
    expect(b[0].name).toBe("panopto");
    expect(JSON.stringify(panoptoFromBlocks(b as never))).toContain("panopto.eu");
  });
  it("keeps nothing that could run", () => {
    const dirty = parsePage(`<div id="x"><svg onload="alert(1)"><a href="javascript:alert(1)">a</a></svg><iframe src="https://evil.test"></iframe><p onclick="alert(1)" style="x">ok<img src="data:text/html,<script>alert(1)</script>"></p><form action="/x"><input name="sesskey"></form>&lt;script&gt;</div>`).querySelector("#x");
    expect(cleanHtml(dirty, S)).toBe("<p>ok</p>&lt;script&gt;");
  });
});
