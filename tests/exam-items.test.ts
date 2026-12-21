import { describe, expect, it } from "vitest";
import { examItems, type PlanCourse } from "../src/schedule/model";

const c = (code: string, examA?: string, examB?: string): PlanCourse => ({ code, name: `Course ${code}`, examA, examB, groups: [] });

describe("examItems", () => {
  it("makes one all-day item per moed with a fixed id", () => {
    const items = examItems([c("00440105", "12-02-2027", "2027-03-10"), c("123", undefined, undefined)], (w) => `Moed ${w}`);
    expect(items.map((x) => x.id)).toEqual(["exam-00440105-A", "exam-00440105-B"]);
    expect(items[0].title).toBe("Moed A · Course 00440105");
    expect(new Date(items[0].due * 1000).getDate()).toBe(12);
    expect(new Date(items[1].due * 1000).getMonth()).toBe(2);
  });
  it("is stable, so adding twice does not duplicate", () => {
    const a = examItems([c("1.2-3", "01-01-2027")], () => "A");
    const b = examItems([c("1.2-3", "01-01-2027")], () => "A");
    expect(a[0].id).toBe(b[0].id);
  });
});
