import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { PRIMARY, degreeHomes, type DegreeTrack } from "../src/grades/degrees";
import { arrange, currentCourses, matchesCourse } from "../src/courses/arrange";
import { db, setKV, type Course } from "../src/db/db";
import { KEEP_OLD, afterItsYear, dueBetween, setOverride } from "../src/reminders";
import { createLocalCourse } from "../src/courses/local";

const sec = (iso: string) => new Date(iso).getTime() / 1000;
const tracks = [{ id: PRIMARY, name: "BSc" }, { id: "msc", name: "MSc" }] as DegreeTrack[];

describe("degreeHomes", () => {
  it("puts a course you teach with the degree of that semester, unless you chose one", () => {
    const h = degreeHomes([
      { id: "old", role: "student", semester: "2024A" }, { id: "new", role: "student", semester: "2026A", degreeId: "msc" },
      { id: "teach", role: "staff", semester: "2026A" }, { id: "teachOld", role: "staff", semester: "2024A" },
      { id: "chosen", role: "staff", semester: "2026A", degreeAt: 5 },
    ], tracks);
    expect(Object.fromEntries(h)).toEqual({ old: PRIMARY, new: "msc", teach: "msc", teachOld: PRIMARY, chosen: PRIMARY });
  });
});

describe("arrange", () => {
  const rows = [{ s: "", i: "", d: "msc" }, { s: "2025B", i: "a", d: PRIMARY }, { s: "2026A", i: "b", d: "msc" }, { s: "2026A", i: "a", d: PRIMARY }];
  const keys = (r: (typeof rows)[number]) => ({ semester: r.s, institution: r.i, degree: r.d });
  const order = (by: "semester" | "institution" | "degree" | "none") => arrange(rows, by, keys, [PRIMARY, "msc"]).map((g) => `${g.key}:${g.items.length}`);
  it("orders sections and keeps every course once", () => {
    expect(order("semester")).toEqual(["2026A:2", "2025B:1", ":1"]);
    expect(order("institution")).toEqual(["a:2", "b:1", ":1"]);
    expect(order("degree")).toEqual([`${PRIMARY}:2`, "msc:2"]);
    expect(order("none")).toEqual([":4"]);
  });
  it("finds by any words, ignoring quotes and points", () => {
    expect(matchesCourse("חדוא 2", 'חדו"א 2מ׳')).toBe(true);
    expect(matchesCourse("algebra", "Calculus")).toBe(false);
  });
});

it("the course picker starts from this semester; between semesters, from the newest", () => {
  const cs = ["2025B", "2026A", "2026B", "", "unknown"].map((semester) => ({ semester }));
  expect(currentCourses(cs, new Date("2026-12-22")).map((c) => c.semester)).toEqual(["2026A", "2026B", "", "unknown"]);
  expect(currentCourses([{ semester: "2024A" }, { semester: "2025B" }], new Date("2026-12-22")).map((c) => c.semester)).toEqual(["2025B"]);
});

describe("deadlines of courses from earlier years", () => {
  it("knows when a course's own year is over", () => {
    expect(afterItsYear("2025B", sec("2026-12-22"))).toBe(true);
    expect(afterItsYear("2025a", sec("2026-09-20"))).toBe(false);
    expect(afterItsYear("2026A", sec("2027-07-01"))).toBe(false); // a course that runs all year
    expect(afterItsYear("unknown", sec("2030-01-01"))).toBe(false);
  });
  beforeEach(async () => {
    await Promise.all(db.tables.map((x) => x.clear()));
    const c = (id: string, semester: string) => ({ id, accountId: "a", fullname: id, shortname: id, semester, role: "student" }) as unknown as Course;
    await db.courses.bulkPut([c("a:1", "2020A"), c("a:2", "2090A")]);
    const due = sec("2090-12-01");
    for (const k of ["a:1", "a:2"]) await db.assignments.put({ id: `${k}:x`, courseId: k, assignId: 1, name: k, duedate: due } as never);
  });
  const ids = async (o = {}) => (await dueBetween(sec("2090-11-01"), sec("2091-01-01"), false, o)).map((x) => x.courseId);
  it("leaves them out, lists them on request, and brings a course back", async () => {
    expect(await ids()).toEqual(["a:2"]);
    expect(await ids({ old: true })).toEqual(["a:1"]);
    await setKV(KEEP_OLD, ["a:1"]);
    expect((await ids()).sort()).toEqual(["a:1", "a:2"]);
  });
  it("keeps one the student gave a personal date", async () => {
    await setOverride("a:1:x", { customDue: sec("2090-12-05"), originalDue: sec("2090-12-01"), reason: "extension", updatedAt: 1 });
    expect((await ids()).sort()).toEqual(["a:1", "a:2"]);
  });
  it("puts a new personal course in the degree on screen", async () => {
    await db.degrees.bulkPut([{ id: PRIMARY, name: "BSc", order: 0, updatedAt: 1 }, { id: "msc", name: "MSc", order: 1, updatedAt: 1 }] as never);
    await setKV("degrees.view", "msc");
    expect((await createLocalCourse("Seminar")).degreeId).toBe("msc");
  });
});
