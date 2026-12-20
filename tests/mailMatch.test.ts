import { describe, expect, it } from "vitest";
import { codeForms, courseOf, type CourseSig } from "../src/mail/match";

const courses: CourseSig[] = [
  { id: "ds", name: "מבני נתונים 1", code: "02340218", staff: ["yoav.levi@demo.ac.il"] },
  { id: "sig", name: "אותות ומערכות", alias: "אותות", code: "00440131", staff: [] },
  { id: "phys", name: "פיזיקה 1", code: "01140071", staff: ["shared@demo.ac.il"] },
];
const m = (subject: string, from = "someone@x.com", preview = "") => ({ subject, preview, from: { address: from } });

describe("course of an email", () => {
  it("knows the short and long forms of a Technion code", () => {
    expect(codeForms("02340218")).toEqual(["02340218", "234218"]);
    expect(codeForms("234218")).toContain("02340218");
  });
  it("matches by staff sender, code or name", () => {
    expect(courseOf(m("הערות על תרגיל", "Yoav.Levi@demo.ac.il"), courses)).toBe("ds");
    expect(courseOf(m("234218 - שאלה על תרגיל 3"), courses)).toBe("ds");
    expect(courseOf(m("Re: 0234-0218 hw"), courses)).toBe("ds");
    expect(courseOf(m("שינוי בבוחן באותות"), courses)).toBe(null);
    expect(courseOf(m("שינוי בבוחן - אותות ומערכות"), courses)).toBe("sig");
  });
  it("does not guess", () => {
    expect(courseOf(m("Invoice 1234021800"), courses)).toBe(null);
    expect(courseOf(m("תזכורת: הרשמה למועד ב"), courses)).toBe(null);
  });
});
