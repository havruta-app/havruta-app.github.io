import { describe, expect, it } from "vitest";
import { findPastExams, hebrewYear, pairExams, parseMoed, parseSemester, parseYear, scoreCandidate } from "../src/moodle/pastExams";

const sec = (name: string, modules: { id: number; name: string; modname?: string; files?: string[]; url?: string }[]) => ({
  name, modules: modules.map((m) => ({ id: m.id, name: m.name, modname: m.modname ?? (m.files ? "folder" : "resource"), url: m.url, files: m.files?.map((f) => ({ filename: f, fileurl: `https://m/${f}` })) })),
});

describe("past exam finder", () => {
  it("reads Hebrew years, Technion codes, academic and plain years", () => {
    expect(hebrewYear('מבחן תשפ"ד')).toBe(2024);
    expect(hebrewYear("בחינה תשפ״ה מועד א")).toBe(2025);
    expect(hebrewYear("תשע'ט")).toBe(2019);
    expect(parseYear("exam_202301_A.pdf")).toEqual({ year: 2024, semester: "a" });
    expect(parseYear("final 2021-22")).toEqual({ year: 2022 });
    expect(parseYear("מבחן 2019 מועד ב")).toEqual({ year: 2019 });
    expect(parseYear("lecture")).toEqual({});
  });
  it("reads semesters and exam dates", () => {
    expect(parseSemester("מבחן חורף")).toBe("a");
    expect(parseSemester("Spring 2023")).toBe("b");
    expect(parseMoed("מבחן מועד א׳")).toBe("a");
    expect(parseMoed('מועד ב"')).toBe("b");
    expect(parseMoed("moed_c_2020")).toBe("c");
    expect(parseMoed("בוחן אמצע סמסטר")).toBe("midterm");
    expect(parseMoed("Midterm 2022")).toBe("midterm");
    expect(parseMoed("exam 2020")).toBe("other");
  });
  it("tells exams from homework and lectures with years in their names", () => {
    expect(scoreCandidate("hw3_solution_2023.pdf", "", "Week 3").isExamish).toBe(false);
    expect(scoreCandidate("פתרון_תרגיל_בית_1_תשפ״ו.pdf", "", "שבוע 1").score).toBeLessThan(4);
    expect(scoreCandidate("lecture_2023_slides.pdf", "", "Week 1").isExamish).toBe(false);
    const ex = scoreCandidate("מבחן_2023_מועד_א.pdf", "מבחנים", "מבחני עבר");
    expect(ex.score).toBeGreaterThanOrEqual(4);
    expect(ex).toMatchObject({ year: 2023, moed: "a", type: "exam" });
    expect(scoreCandidate("Exam 2022 Moed B - solution.pdf", "", "").type).toBe("solution");
    expect(scoreCandidate("מבחן 2022 עם פתרון.pdf", "", "").type).toBe("both");
  });
  it("walks folders, links and pages, and skips videos", () => {
    const found = findPastExams([
      sec("מבחני עבר", [
        { id: 1, name: "מבחנים", files: ["מבחן_תשפ״ג_מועד_א.pdf", "פתרון_מבחן_תשפ״ג_מועד_א.pdf", "מבחן_תשפ״ג_מועד_ב.pdf", "exam_recording_2023.mp4"] },
        { id: 2, name: "Final exam 2021 Moed A", modname: "url", url: "https://drive.example/x" },
      ]),
      sec("שבוע 1", [{ id: 3, name: "הרצאה 1", files: ["lecture1.pdf"] }, { id: 4, name: "תרגיל בית 1 - פתרון 2023", files: ["hw1_sol.pdf"] }]),
    ], 2026);
    expect(found.map((f) => f.fileName).sort()).toEqual(["Final exam 2021 Moed A", "מבחן_תשפ״ג_מועד_א.pdf", "מבחן_תשפ״ג_מועד_ב.pdf", "פתרון_מבחן_תשפ״ג_מועד_א.pdf"].sort());
  });
  it("a folder named for exams and solutions does not make every file a solution", () => {
    const f = findPastExams([sec("Past exams", [{ id: 9, name: "Exams and solutions", files: ["exam_2023_moed_a.pdf", "exam_2023_moed_a_solution.pdf"] }])], 2026);
    expect(f.map((x) => x.type)).toEqual(["exam", "solution"]);
  });
  it("pairs each exam with its solution and orders newest first", () => {
    const groups = pairExams(findPastExams([sec("מבחני עבר", [{ id: 1, name: "מבחנים", files: [
      "מבחן_2022_מועד_א.pdf", "פתרון_מבחן_2022_מועד_א.pdf", "מבחן_2023_מועד_ב.pdf", "מבחן_2023_מועד_א.pdf", "פתרון_2023_מועד_א.pdf"] }])], 2026));
    expect(groups.map((g) => `${g.year}${g.moed}`)).toEqual(["2023a", "2023b", "2022a"]);
    expect(groups[0].exam?.fileName).toBe("מבחן_2023_מועד_א.pdf");
    expect(groups[0].solution?.fileName).toBe("פתרון_2023_מועד_א.pdf");
    expect(groups[1].solution).toBeUndefined();
  });
});
