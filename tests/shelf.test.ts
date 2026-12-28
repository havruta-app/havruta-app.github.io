/** The shelf by semester, and saying that the notebooks are kept only here. */
import { describe, expect, it } from "vitest";
import { bySemester, currentOf, fits, nudgeFor, semesterChoices, semestersOf, semOf } from "../src/notes/semesters";

const NOW = new Date(2026, 3, 10), book = (id: string, semester?: string, own?: string) => ({ id, extra: !semester, course: semester === undefined ? undefined : { semester }, semester: own, pinned: false, at: 0, notes: [], files: [] });
const all = [book("p"), book("a", "2025a"), book("lab", undefined, "2025B"), book("b", "2025B"), book("old", "2024S"), book("x", "")];

describe("semesters", () => {
  it("are shown only when the courses are in two or more, newest first", () => {
    expect(semestersOf(all)).toEqual(["2025B", "2025A", "2024S"]); expect(semestersOf([all[1], all[0], all[5]])).toEqual([]);
    expect(semestersOf([all[1], all[2]])).toEqual([]); // the student's own notebook alone does not make a second semester
    expect(currentOf(semestersOf(all), NOW)).toBe("2025B");
  });
  it("a course's semester wins over one given by hand", () => { expect(semOf({ course: { semester: "2025a" }, semester: "2020A" })).toBe("2025A"); expect(semOf({ semester: "2025B" })).toBe("2025B"); expect(semOf({})).toBe(""); });
  it("filters by one, and the personal ones stay personal also with a semester", () => {
    const ids = (f: string) => all.filter((b) => fits(b, f, +NOW)).map((b) => b.id); expect(ids("sem:2025B")).toEqual(["lab", "b"]); expect(ids("personal")).toEqual(["p", "lab"]); expect(ids("all")).toHaveLength(6); expect(ids("courses")).toEqual(["a", "b", "old", "x"]);
  });
  it("groups them newest first, unknown and personal at the end", () => expect(bySemester(all).map((g) => [g.key, g.items.map((b) => b.id)])).toEqual([["2025B", ["lab", "b"]], ["2025A", ["a"]], ["2024S", ["old"]], ["unknown", ["x"]], ["personal", ["p"]]]));
  it("offers the semesters around now and those of the courses", () => { const c = semesterChoices(["2019A"], NOW); expect(c).toContain("2025B"); expect(c).toContain("2019A"); expect(c[0]).toBe("2026S"); });
});

describe("only in Havruta", () => {
  const x = { disk: false, cloud: null, cloudOn: false, links: 0, canFolder: true, wrote: false, fine: [] as string[] };
  it("is said when a cloud is connected and the notebooks are off, and not when they are on", () => { expect(nudgeFor({ ...x, cloud: { can: true } })).toBe("cloud"); expect(nudgeFor({ ...x, cloud: { can: true }, cloudOn: true })).toBeNull(); expect(nudgeFor({ ...x, cloud: { can: true }, disk: true })).toBeNull(); });
  it("is said when folders are only read, or the backup is a folder", () => { expect(nudgeFor({ ...x, links: 1 })).toBe("folder"); expect(nudgeFor({ ...x, cloud: { can: false } })).toBe("folder"); expect(nudgeFor({ ...x, links: 1, canFolder: false })).toBeNull(); });
  it("is said to whoever already wrote something, and to nobody else", () => { expect(nudgeFor({ ...x, wrote: true })).toBe("start"); expect(nudgeFor(x)).toBeNull(); });
  it("stays away once the student said it is fine, until something new is connected", () => { expect(nudgeFor({ ...x, wrote: true, fine: ["start"] })).toBeNull(); expect(nudgeFor({ ...x, wrote: true, cloud: { can: true }, fine: ["start"] })).toBe("cloud"); });
});
