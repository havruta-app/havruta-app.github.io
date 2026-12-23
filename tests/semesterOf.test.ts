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
});
