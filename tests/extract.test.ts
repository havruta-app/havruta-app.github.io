import { describe, expect, it } from "vitest";
import { extractCandidates, findDates, findTime, keyPoints, kindOf } from "../src/calendar/extract";

// Sunday 20 December 2026, 10:00
const ref = new Date(2026, 11, 20, 10, 0);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("findDates", () => {
  it("reads numeric, Hebrew, English and relative dates", () => {
    expect(findDates("ההגשה עד 24/12", ref).map(ymd)).toEqual(["2026-12-24"]);
    expect(findDates("המבחן ב-5.1", ref).map(ymd)).toEqual(["2027-01-05"]);
    expect(findDates("מועד ב׳ ב-12.2.27", ref).map(ymd)).toEqual(["2027-02-12"]);
    expect(findDates("ב-3 בינואר", ref).map(ymd)).toEqual(["2027-01-03"]);
    expect(findDates("due Jan 7th", ref).map(ymd)).toEqual(["2027-01-07"]);
    expect(findDates("מחר בבוקר", ref).map(ymd)).toEqual(["2026-12-21"]);
    expect(findDates("ביום רביעי", ref).map(ymd)).toEqual(["2026-12-23"]);
    expect(findDates("next monday", ref).map(ymd)).toEqual(["2026-12-21"]);
    expect(findDates("בשעה 14:30 בכיתה 3", ref)).toEqual([]);
  });
});

describe("findTime and kind", () => {
  it("reads times and ranges", () => {
    expect(findTime("בין 16 ל-18")).toEqual({ start: "16:00", end: "18:00" });
    expect(findTime("10:00-12:00")).toEqual({ start: "10:00", end: "12:00" });
    expect(findTime("בשעה 14")).toEqual({ start: "14:00", end: "15:00" });
    expect(findTime("at 2pm")).toEqual({ start: "14:00", end: "15:00" });
    expect(findTime("עד 24/12")).toBeNull();
  });
  it("classifies", () => {
    expect(kindOf("בוחן אמצע")).toBe("exam");
    expect(kindOf("יש להגיש את התרגיל")).toBe("homework");
    expect(kindOf("שעות קבלה מבוטלות")).toBe("meeting");
  });
});

describe("extractCandidates", () => {
  const msgs = [
    { id: "a", courseId: "c1", subject: "שעות קבלה", text: "שעות הקבלה ביום רביעי בין 16 ל-18 בחדר 302.", created: ref.getTime() / 1000 },
    { id: "b", courseId: "c1", subject: "תרגיל 4", text: "ההגשה עד 24/12 בשעה 23:59. בהצלחה!", created: ref.getTime() / 1000 - 3600 },
    { id: "c", courseId: "c1", subject: "ישן", text: "המבחן היה ב-1/12.", created: ref.getTime() / 1000 },
    { id: "d", courseId: "c1", subject: "כללי", text: "נתראה ב-30/12.", created: ref.getTime() / 1000 },
  ];
  const c = extractCandidates(msgs, { now: ref });
  it("finds meetings and deadlines with time, skips past and unclassified", () => {
    expect(c.map((x) => [x.kind, x.date, x.allDay ? "" : x.start])).toEqual([["meeting", "2026-12-23", "16:00"], ["homework", "2026-12-24", "23:59"]]);
    expect(c[1].source.id).toBe("b");
  });
  it("does not offer known or dismissed items again", () => {
    expect(extractCandidates(msgs, { now: ref, dismissed: new Set([c[0].key]) }).length).toBe(1);
  });
  it("key points prefer dated and change sentences", () => {
    const k = keyPoints([{ id: "x", courseId: "c", subject: "s", text: "שלום לכולם. התרגול עבר לחדר 4 ביום רביעי. תודה.", created: ref.getTime() / 1000 }]);
    expect(k.map((x) => x.text)).toEqual(["התרגול עבר לחדר 4 ביום רביעי"]);
  });
});
