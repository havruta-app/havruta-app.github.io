import { describe, expect, it } from "vitest";
import { DEFAULT_RUBRIC, readSubmission } from "../src/staff/workspace";
import { filterSubs, isDone, nextToGrade, parseMoodleGrade, progressByTa, shownTotal, sortSubs, type Sub } from "../src/staff/grading";
import { placeOf } from "../src/notes/folderLink";
import { kindOfFile, supported } from "../src/notes/myFiles";

const sub = (userid: number, name: string, extra: Partial<Sub> = {}): Sub => ({ userid, name, status: "submitted", ...extra });

describe("grading: groups, Moodle grades, files", () => {
  it("puts group members next to each other, groups in natural order, no group last", () => {
    const list = [sub(1, "Dana", { groupId: 10, groupName: "Group 10" }), sub(2, "Avi"), sub(3, "Noa", { groupId: 2, groupName: "Group 2" }), sub(4, "Eli", { groupId: 10, groupName: "Group 10" }), sub(5, "Gal", { groupId: 2, groupName: "Group 2" })];
    expect(sortSubs(list, "group").map((s) => s.name)).toEqual(["Gal", "Noa", "Dana", "Eli", "Avi"]);
    expect(sortSubs(list, "name").map((s) => s.name)).toEqual(["Avi", "Dana", "Eli", "Gal", "Noa"]);
  });

  it("reads Moodle grade strings", () => {
    expect(parseMoodleGrade("85.50000")).toBe(85.5);
    expect(parseMoodleGrade("-1.00000")).toBeUndefined();
    expect(parseMoodleGrade("")).toBeUndefined();
    expect(parseMoodleGrade("0.00000")).toBe(0);
  });

  it("counts a grade another TA saved in Moodle as graded", () => {
    const r = DEFAULT_RUBRIC;
    const a = sub(1, "A", { moodleGrade: 90 }), b = sub(2, "B");
    expect(isDone(a, undefined, r)).toBe(true);
    expect(shownTotal(a, undefined, r)).toBe(90);
    expect(filterSubs([a, b], {}, r, "todo").map((s) => s.userid)).toEqual([2]);
    expect(filterSubs([a, b], {}, r, "graded").map((s) => s.userid)).toEqual([1]);
    expect(nextToGrade([a, b], {}, r)?.userid).toBe(2);
    expect(progressByTa({ mode: "none" }, [a, b], {}, r, ["me"]).me).toEqual({ assigned: 2, done: 1 });
    // A grade given here wins over the one in Moodle.
    expect(shownTotal(a, { q: {}, deductions: [], pins: [], comment: "", at: 1 }, r)).toBe(90);
  });

  it("collects text and files from every plugin, without duplicates or folder entries", () => {
    const r = readSubmission({ userid: 0, status: "submitted", plugins: [
      { type: "onlinetext", editorfields: [{ text: "" }, { text: "<p>answer</p>" }] },
      { type: "file", fileareas: [{ files: [{ filename: "hw.pdf", fileurl: "https://m/pluginfile.php/1/hw.pdf" }, { filename: ".", fileurl: "https://m/pluginfile.php/1/" }] }] },
      { type: "comments", fileareas: [{ files: [{ filename: "hw.pdf", fileurl: "https://m/pluginfile.php/1/hw.pdf" }] }] },
    ] }, (u) => `${u}?token=x`);
    expect(r.text).toBe("<p>answer</p>");
    expect(r.files).toEqual([{ name: "hw.pdf", url: "https://m/pluginfile.php/1/hw.pdf?token=x" }]);
    expect(readSubmission(undefined, (u) => u)).toEqual({ text: undefined, files: [] });
  });
});

describe("notes folder: course folder at any depth, every file type", () => {
  const courses = [{ id: "c1", fullname: "Introduction to Data Structures and Algorithms", shortname: "234218" }, { id: "c2", fullname: "Calculus 1", shortname: "104031" }];
  it("finds the course folder at the top or deeper, and keeps the subfolder", () => {
    expect(placeOf("Introduction to Data Structures and Algorithms/Lectures/Week 1/l1.pdf", {}, courses)).toEqual({ courseId: "c1", base: "Introduction to Data Structures and Algorithms", dir: "Lectures/Week 1" });
    expect(placeOf("2026/Semester A/234218 DS/hw1.pdf", {}, courses)).toEqual({ courseId: "c1", base: "2026/Semester A/234218 DS", dir: "" });
    expect(placeOf("loose.pdf", {}, courses)).toBeNull();
    expect(placeOf("Random/x.pdf", {}, courses)).toBeNull();
    expect(placeOf("Old stuff/Calculus 1/x.pdf", { "Old stuff": "-" }, courses)).toBeNull();
    expect(placeOf("Infi/x.pdf", { Infi: "c2" }, courses)).toEqual({ courseId: "c2", base: "Infi", dir: "" });
  });
  it("keeps every real file, reads Office and code", () => {
    expect(kindOfFile("summary.docx")).toBe("office");
    expect(kindOfFile("slides.pptx")).toBe("office");
    expect(kindOfFile("main.py")).toBe("text");
    expect(kindOfFile("notes.note")).toBe("other");
    expect(supported("notes.note")).toBe(true);
    expect(supported(".DS_Store")).toBe(false);
    expect(supported("~$summary.docx")).toBe(false);
    expect(supported("Thumbs.db")).toBe(false);
  });
});
