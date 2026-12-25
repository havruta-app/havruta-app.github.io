import { describe, expect, it } from "vitest";
import { courseName, setNames, setPrefsCache } from "../src/courses/prefs";
import { shortName } from "../src/courses/shortName";

describe("a course name without its number", () => {
  it.each([
    ["02340218 - מבני נתונים 1", "מבני נתונים 1"], ["מבני נתונים 1 - 02340218", "מבני נתונים 1"], ["מבני נתונים 1 (234218)", "מבני נתונים 1"],
    ["[02340218] Data Structures 1", "Data Structures 1"], ["0368-1105-01 מבוא מורחב למדעי המחשב", "מבוא מורחב למדעי המחשב"], ["203.4770.01: תכנות תחרותי", "תכנות תחרותי"],
    ["201-1-9531 חדו״א 2מ׳ אביב 2026", "חדו״א 2מ׳ אביב 2026"],
  ])("%s", (full, short) => expect(shortName(full)).toBe(short));
  it.each(["חדו״א 1", "פיזיקה 2מ׳", "סמינר 2025-2026", "סמינר 2025", "02340218", "104 סוגיות במשפט", "Windows 98765x", "x"])("%s stays as it is", (full) => expect(shortName(full)).toBe(full));
  it("two groups in one semester keep their numbers, and the student's own name always wins", () => {
    const a = { id: "a", fullname: "מבוא 0368110501", semester: "2026A" }, b = { id: "b", fullname: "מבוא 0368110502", semester: "2026A" }, c = { id: "c", fullname: "מבוא 0368110501", semester: "2025A" };
    setPrefsCache({}); setNames([a, b]); expect(courseName(a)).toBe(a.fullname);
    setNames([a, { ...c, fullname: "מבוא 0368110507" }]); expect(courseName(a)).toBe("מבוא");
    setPrefsCache({ a: { alias: "שלי 02340218" } }); expect(courseName(a)).toBe("שלי 02340218"); setPrefsCache({});
  });
});
