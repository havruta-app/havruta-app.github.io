import { describe, expect, it } from "vitest";
import { NEXT, opensNext, PLANNED, semesterGraph, uniqueOwn, UNKNOWN, type Own } from "../src/degree/plan";
import type { PlanCourse } from "../src/schedule/model";

const c = (code: string, prereq?: string): PlanCourse => ({ code, name: `n${code}`, prereq, groups: [] });
const catalog = [c("02340001"), c("02340002", "02340001"), c("02340003", "02340002"), c("02340004", "02340003"), c("02340005", "02340001 ו-02349999"), c("09990001", "02340002")];
const o = (code: string, semester: string, status: Own["status"]): Own => ({ code, name: `n${code}`, semester, status });
const own = [o("02340001", "2026B", "done"), o("02340002", "2027A", "current")];

describe("the degree tree by semesters", () => {
  it("puts semesters in order, summer after spring; no semester first, planned and next last", () => {
    const g = semesterGraph({ own: [...own, o("a", "2026S", "done"), o("b", "2026A", "done"), o("x", "", "done"), o("p", "", "planned")], catalog });
    expect(g.heads).toEqual([UNKNOWN, "2026A", "2026B", "2026S", "2027A", PLANNED, NEXT]);
  });
  it("draws what each course needs, and what opens next", () => {
    const g = semesterGraph({ own, catalog }), at = (x: string) => g.nodes.find((n) => n.code === x);
    expect(g.edges).toContainEqual({ from: "02340001", to: "02340002", kind: "and" });
    expect(at("02340003")).toMatchObject({ status: "open", layer: 2 });
    expect(at("02340004")).toBeUndefined(); // still needs a course that wasn't taken
    expect(at("02340005")).toBeUndefined(); // half of what it needs
  });
  it("the student's own field comes first", () => expect(opensNext(own, catalog, []).map((x) => x.code)).toEqual(["02340003", "09990001"]));
  it("a course that wasn't passed opens nothing", () => expect(opensNext([own[0], o("02340002", "2026S", "failed")], catalog, [])).toEqual([]));
  it("lines added by hand work with no catalog at all", () => {
    const g = semesterGraph({ own: [o("m1", "2026A", "done"), o("m2", "2026B", "current")], catalog: [], extra: [{ from: "m1", to: "m2" }] });
    expect(g.edges).toEqual([{ from: "m1", to: "m2", kind: "manual" }]); expect(g.heads).toEqual(["2026A", "2026B"]);
  });
  it("a course of another degree isn't drawn but is mentioned", () => {
    const g = semesterGraph({ own, catalog, other: (x) => (x === "02340001" ? "ba" : undefined) });
    expect(g.nodes.map((n) => n.code)).not.toContain("02340001");
    expect(g.elsewhere).toEqual([{ to: "02340002", code: "02340001", name: "n02340001", degree: "ba", done: true }]);
  });
  it("a course taken twice shows once", () => {
    expect(uniqueOwn([o("1", "2026A", "failed"), o("1", "2026B", "done")])).toEqual([o("1", "2026B", "done")]);
    expect(uniqueOwn([o("1", "2026A", "done"), o("1", "2026B", "current")])).toEqual([o("1", "2026A", "done")]);
  });
});
