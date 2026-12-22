import { describe, expect, it } from "vitest";
import type { CourseSection } from "../src/db/db";
import { SURE, findSyllabus, nameScore } from "../src/study/findSyllabus";

const f = (filename: string) => ({ filename, fileurl: `https://m.example/webservice/pluginfile.php/1/${encodeURIComponent(filename)}` });
const sec = (name: string, modules: Partial<CourseSection["modules"][number]>[], summary = ""): CourseSection => ({ id: `c:${name}`, courseId: "c", name, summary, modules: modules.map((m, i) => ({ id: name.length * 100 + i, name: "", modname: "resource", ...m })) });

describe("finding the syllabus by name", () => {
  it("knows its many names, in both languages", () => {
    for (const n of ["סילבוס", "סילאבוס 2026.pdf", "סילבוס_מעודכן_תשפ״ז.docx", "Syllabus-2026.pdf", "CourseSyllabus.pdf", "מידע כללי", "דף מידע", "דף_מידע_לקורס.pdf", "נהלי הקורס", "תוכנית הקורס", "הרכב הציון", "General Information", "course_info.pdf", "CourseInfo.pdf", "Course outline", "Info sheet"]) expect([n, nameScore(n) >= SURE]).toEqual([n, true]);
    for (const n of ["הרצאה 1", "תרגיל בית 2.pdf", "פתרון מבחן.pdf", "Lecture 3.pdf", "כללי", "syllabus quiz", "לוח מודעות"]) expect([n, nameScore(n) >= SURE]).toEqual([n, false]);
  });
  it("ranks the syllabus above a general page, and reads folders, pages and labels", () => {
    const got = findSyllabus([
      sec("כללי", [{ name: "מידע כללי", modname: "page", files: [f("index.html"), f("logo.png")] }, { name: "לוח", modname: "label", description: "<p>מרצה: ד״ר כהן</p><p>מבחן סופי 80%, תרגילים 20% מהציון</p>" }]),
      sec("מסמכים", [{ name: "קבצים", modname: "folder", files: [f("הרצאה 1.pdf"), f("סילבוס.pdf")] }]),
      sec("שבוע 1", [{ name: "הרצאה 1", files: [f("lec1.pdf")] }]),
    ]);
    expect(got.map((c) => [c.title, c.file?.filename])).toEqual([["סילבוס.pdf", "סילבוס.pdf"], ["מידע כללי", "index.html"], ["לוח", undefined]]);
    expect(got[2].text).toContain("80%"); expect(got[2].score).toBeLessThan(SURE);
  });
  it("a file in a syllabus activity counts even with a meaningless name; solutions in it don't", () => {
    const got = findSyllabus([sec("x", [{ name: "סילבוס הקורס", files: [f("doc123.pdf")] }]), sec("מידע כללי", [{ name: "קבצים", modname: "folder", files: [f("פתרון תרגיל 1.pdf"), f("aaa.pdf")] }])]);
    expect(got.map((c) => c.title)).toEqual(["doc123.pdf", "aaa.pdf"]); expect(got[0].score).toBeGreaterThanOrEqual(SURE); expect(got[1].score).toBeLessThan(SURE);
  });
  it("what can't be read is offered as a link; nothing suitable gives nothing", () => {
    const got = findSyllabus([sec("a", [{ name: "Syllabus", modname: "url", files: [{ filename: "Syllabus", fileurl: "https://uni.example/s" }] }, { name: "old", files: [f("סילבוס.doc")] }])]);
    expect(got.every((c) => c.url && !c.file)).toBe(true); expect(got).toHaveLength(2);
    expect(findSyllabus([sec("שבוע 1", [{ name: "הרצאה 1", files: [f("a.pdf")] }])])).toEqual([]); expect(findSyllabus([])).toEqual([]);
  });
});
