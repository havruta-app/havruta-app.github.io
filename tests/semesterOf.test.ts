import { describe, expect, it } from "vitest";
import { semesterOf } from "../src/courses/semesterOf";
const d = (s: string) => Date.parse(`${s}T00:00:00Z`) / 1000;
const of = (start: string, end: string, ...names: string[]) => semesterOf({ startdate: start ? d(start) : undefined, enddate: end ? d(end) : undefined, names });

describe("the semester of a course", () => {
  it("believes the name before the date the site was made", () => {
    for (const n of ["סטטיסטיקה סמסטר ב'", "סטטיסטיקה - סמ' ב", "סטטיסטיקה סמסטר ב׳", "Statistics (Semester B)", "Statistics Spring 2025", "סטטיסטיקה אביב", "203.1110_2025b"]) expect(of("2024-10-20", "", n), n).toBe("2024B");
    expect(of("2024-08-10", "", "מבוא סמסטר א")).toBe("2024A");
    expect(of("2025-08-03", "", "אלגברה קיץ")).toBe("2024S");
    expect(of("2024-10-27", "", "סדנה סמסטר קיץ")).toBe("2024S");
    expect(of("2024-10-27", "", "סמינר שנתי")).toBe("2024A");
    expect(of("2025-03-01", "", "פרויקט סמסטר א'+ב'")).toBe("2024A");
  });
  it("reads the year from the name", () => {
    expect(of("", "", "כלכלה סמסטר ב תשפ\"ה")).toBe("2024B");
    expect(of("2026-01-05", "", "כלכלה תשפ״ד סמסטר א")).toBe("2023A");
    expect(of("", "", "Economics 2025-26 Semester A")).toBe("2025A");
    expect(of("", "", "כלכלה תש\"פ סמסטר א")).toBe("2019A");
    expect(of("2025-03-10", "", "כלכלה תשפ\"ה")).toBe("2024B");
  });
  it("doesn't take other words for a semester", () => {
    for (const n of ["אוניברסיטת תל אביב", "תל-אביב בראי הספרות", "Spring Framework", "מבוא א'", "חשבון 2", "Winter Sports", "ויטמין ב", "2025 trends"]) expect(of("2024-10-27", "", n), n).toBe("2024A");
  });
  it("uses the middle of the course's dates", () => {
    expect(of("2024-08-01", "2025-02-28", "x")).toBe("2024A"); // the site was made in August
    expect(of("2024-10-27", "2025-02-20", "x")).toBe("2024A");
    expect(of("2025-01-25", "2025-07-10", "x")).toBe("2024B"); // made in January for the spring
    expect(of("2025-03-16", "2025-09-30", "x")).toBe("2024B"); // with the exams
    expect(of("2025-07-20", "2025-10-05", "x")).toBe("2024S");
    expect(of("2024-08-15", "2025-08-15", "x")).toBe("2024A"); // Moodle's default end, a year later
  });
  it("goes by the start alone when that is all there is, and says so when there is nothing", () => {
    expect(of("2024-10-27", "", "x")).toBe("2024A");
    expect(of("2025-03-10", "2025-03-01", "x")).toBe("2024B");
    expect(semesterOf({ names: ["x"] })).toBe("unknown");
  });
  it("reads Haifa's course codes, which know the semester better than the dates", () => {
    // Every course below opens on the same day in Moodle.
    const haifa = (short: string, full = "x") => semesterOf({ site: "il-haifa", startdate: d("2024-11-03"), names: [full, short] });
    for (const [short, sem] of [["203-1130-A01-2025", "2024A"], ["203-1210-A01-2025", "2024A"], ["203-2110-B01-2025", "2024B"], ["203-3210-B01-2025", "2024B"], ["203-8010-S01-2025", "2024S"], ["203-8006-S01-2025", "2024S"], ["203-4724-S01-2025", "2024S"], ["318-3702-A01-2025", "2024A"], ["203-1110-B02-2026", "2025B"]]) expect(haifa(short), short).toBe(sem);
    for (const [full, sem] of [["מערכות הפעלה 25 2110 ב01", "2024B"], ["תכנות תחרותי 25 8010 ק01", "2024S"], ["ארגון המחשב ושפות סף 25 1130 א01", "2024A"], ["PROJECT IN REAL TIME SYSTEMS 25 4724 S01", "2024S"]]) expect(haifa("x", full), full).toBe(sem);
    expect(haifa("library_orientation")).toBe("2024A");
  });
  it("reads the Technion's term codes", () => {
    const t = (short: string, start: string) => semesterOf({ site: "il-technion", startdate: d(start), names: ["x", short] });
    expect(["00440268.200", "00440268.201", "00440268.202"].map((s) => t(s, "2025-10-26"))).toEqual(["2025A", "2025B", "2025S"]);
    expect(t("00440268.201", "2026-03-15")).toBe("2025B");
  });
  it("doesn't read one university's code at another", () => {
    const s = (site: string | undefined, short: string) => semesterOf({ site, startdate: d("2024-11-03"), names: ["x", short] });
    for (const site of [undefined, "il-tau", "il-huji", "il-biu"]) expect([s(site, "203-2110-B01-2025"), s(site, "00440268.201")]).toEqual(["2024A", "2024A"]);
    expect(s("il-tau", "0609101801")).toBe("2024A"); expect(s("il-biu", "868922001")).toBe("2024A"); expect(s("il-huji", "55506_4")).toBe("2024A");
    expect(s("il-bgu", "202.1.2011-2025b")).toBe("2024B");
  });
});
