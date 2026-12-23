import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKV, setKV, type Course, type Grade } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { ALL, PRIMARY, bySemester, degreeForNew, degreeOf, inDegree, liveTracks, validView, type DegreeTrack } from "../src/grades/degrees";
import { readTracks } from "../src/grades/degreeStore";
import { addDegree, assignDegree, assignSemester, deleteDegree, editDegree, setActiveDegree } from "../src/grades/degreeEdit";
import { averageChange, averageOf, gradeRows, type ManualCourse } from "../src/grades/overview";
import { whatIf } from "../src/grades/calc";
import { buildGraph } from "../src/schedule/prereqGraph";
import type { PlanCourse } from "../src/schedule/model";

const course = (n: number, semester: string, x: Partial<Course> = {}): Course => ({ id: `a:${n}`, accountId: "a", moodleId: n, shortname: `c${n}`, fullname: `Course ${n}`, courseHash: `h${n}`, semester, role: "student", lastSync: 1, ...x });
const total = (n: number, raw: number): Grade => ({ id: `a:${n}:t`, courseId: `a:${n}`, name: "x", itemtype: "manual", raw, min: 0, max: 100 }) as unknown as Grade;
const add = (active = true) => addDegree({ name: "M.Sc.", type: "master", targetCredits: 36, thesisCredits: 12 }, { name: "B.Sc.", type: "bachelor" }, active);

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe("nothing changes for one degree", () => {
  it("courses saved before degrees existed keep working, with no tracks and no filtering", async () => {
    await db.courses.bulkPut([course(1, "2024a"), course(2, "2025a")]);
    expect(await readTracks()).toEqual([]);
    const list = await db.courses.toArray();
    expect(inDegree(list, [], ALL)).toHaveLength(2); expect(inDegree(list, [], "gone")).toHaveLength(2); expect(validView("x", [])).toBe(ALL);
    expect(list.every((c) => !("degreeId" in c))).toBe(true); expect(degreeForNew("2026a", list, [])).toBeUndefined();
  });
  it("adding a second degree leaves every course in the first, with the target it already had", async () => {
    await setKV("grades.degreeTarget", 155); await db.courses.put(course(1, "2024a"));
    const id = await add(), tracks = await readTracks();
    expect(tracks.map((d) => [d.id, d.name, d.targetCredits, !!d.isActive])).toEqual([[PRIMARY, "B.Sc.", 155, false], [id, "M.Sc.", 36, true]]);
    expect(degreeOf((await db.courses.get("a:1"))!, tracks)).toBe(PRIMARY);
    await editDegree(PRIMARY, { targetCredits: 120 }); expect(await getKV("grades.degreeTarget", 0)).toBe(120);
    await setActiveDegree(PRIMARY); expect((await readTracks()).filter((d) => d.isActive).map((d) => d.id)).toEqual([PRIMARY]);
  });
});

describe("each degree has its own numbers", () => {
  it("average, credits, change and what-if never mix", async () => {
    const id = await add(), tracks = await readTracks();
    const courses = [course(1, "2023a"), course(2, "2024a"), course(3, "2025a", { degreeId: id }), course(4, "2026a", { degreeId: id })];
    const manual: ManualCourse[] = [{ id: "s", name: "Sport", credits: 1, grade: 100, semester: "2023a" }, { id: "t", name: "Seminar", credits: 2, grade: 95, semester: "2026a", degreeId: id }];
    const grades = [total(1, 60), total(2, 70), total(3, 90), total(4, 98)], meta = Object.fromEntries(courses.map((c) => [c.id, { credits: 4 }]));
    const of = (d: string) => { const rows = gradeRows(inDegree(courses, tracks, d), grades, meta, {}), m = inDegree(manual, tracks, d); return { rows, m, a: averageOf(rows, m), ch: averageChange(rows, m) }; };
    const b = of(PRIMARY), m = of(id);
    expect(b.a.average).toBeCloseTo((60 * 4 + 70 * 4 + 100) / 9, 5); expect(b.a.earnedCredits).toBe(9);
    expect(m.a.average).toBeCloseTo((90 * 4 + 98 * 4 + 95 * 2) / 10, 5); expect(m.a.earnedCredits).toBe(10);
    expect(m.ch).toBeCloseTo(m.a.average! - 90, 5); // compared with the master's own first semester, not the bachelor's
    const sim = whatIf(m.rows.map((r) => ({ id: r.c.id, credits: 4, final: r.res, tryGrade: r.c.id === "a:3" ? 100 : null })));
    expect(sim.now.average).toBe(94); expect(sim.tried.average).toBe(99);
  });
});

describe("assigning courses", () => {
  beforeEach(async () => {
    await db.courses.bulkPut([course(1, "2023a"), course(2, "2024b"), course(3, "2025a"), course(4, "2026a"), course(5, "2026a", { role: "staff" })]);
    await setKV("grades.manual", [{ id: "m1", name: "Sport", credits: 1, grade: 90, semester: "2025a" }]);
  });
  it("a whole semester, or from it onwards, typed courses included, teaching left out", async () => {
    const id = await add();
    expect(await assignSemester("2025a", false, id)).toBe(2);
    expect((await db.courses.toArray()).filter((c) => c.degreeId).map((c) => c.id)).toEqual(["a:3"]); expect((await getKV<ManualCourse[]>("grades.manual", []))[0].degreeId).toBe(id);
    expect(await assignSemester("2024b", true, id)).toBe(4);
    expect((await db.courses.toArray()).filter((c) => c.degreeId).map((c) => c.id)).toEqual(["a:2", "a:3", "a:4"]);
    await assignDegree(["a:4"], PRIMARY); expect("degreeId" in (await db.courses.get("a:4"))!).toBe(false);
    expect(bySemester([{ semester: undefined }, { semester: "2025a" }], "2024a", true)).toHaveLength(1);
  });
  it("deleting a degree keeps every course and grade", async () => {
    const id = await add(); await assignSemester("2025a", true, id); await db.grades.put(total(3, 88)); await setKV("degrees.view", id);
    expect(await deleteDegree(id)).toBe(3);
    expect(await db.courses.count()).toBe(5); expect(await db.grades.count()).toBe(1); expect((await db.courses.toArray()).some((c) => c.degreeId)).toBe(false);
    expect((await getKV<ManualCourse[]>("grades.manual", []))[0].degreeId).toBeUndefined();
    const left = await readTracks(); expect(left.map((d) => [d.id, d.isActive])).toEqual([[PRIMARY, true]]); expect(validView(await getKV("degrees.view", ""), left)).toBe(ALL);
    expect(await deleteDegree(PRIMARY)).toBe(0); expect(await readTracks()).toHaveLength(1);
  });
  it("a course whose degree is unknown here counts in the first one", async () => { await add(); expect(degreeOf({ degreeId: "from-another-device" }, await readTracks())).toBe(PRIMARY); });
  it("new Moodle courses go by their semester", () => {
    const tr = (id: string, isActive = false): DegreeTrack => ({ id, name: id, type: "custom", isActive, sortOrder: id === PRIMARY ? 0 : 1, updatedAt: 1 }), tracks = [tr(PRIMARY), tr("m", true)];
    const known = [{ semester: "2023a" }, { semester: "2024a" }, { semester: "2026a", degreeId: "m" }];
    expect(["2027a", "2026a", "2025b", "2022a", undefined].map((s) => degreeForNew(s, known, tracks))).toEqual(["m", "m", undefined, undefined, "m"]);
    expect(liveTracks([tr("m"), { ...tr("x"), deleted: true }, tr(PRIMARY)]).map((d) => d.id)).toEqual([PRIMARY, "m"]);
  });
});

describe("backup", () => {
  it("tracks and assignments travel; the newest choice wins; an old backup changes nothing", async () => {
    await db.courses.bulkPut([course(1, "2025a"), course(2, "2026a")]); const id = await add(); await assignDegree(["a:2"], id);
    const snap = JSON.parse(JSON.stringify(await exportSnapshot()));
    await Promise.all(db.tables.map((t) => t.clear())); await importSnapshot(snap);
    expect((await db.degrees.toArray()).map((d) => d.name).sort()).toEqual(["B.Sc.", "M.Sc."]); expect((await db.courses.get("a:2"))!.degreeId).toBe(id);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5000); await assignDegree(["a:1"], id); await editDegree(id, { name: "Master's" }); vi.restoreAllMocks();
    await importSnapshot(snap);
    expect((await db.courses.get("a:1"))!.degreeId).toBe(id); expect((await db.degrees.get(id))!.name).toBe("Master's");
    const { degrees: _none, sha256: _h, ...old } = snap; await importSnapshot({ ...old, schema: 10, courses: [course(1, "2025a")] } as never);
    expect((await db.courses.get("a:1"))!.degreeId).toBe(id); expect(await db.degrees.count()).toBe(2);
  });
});

describe("the prerequisite tree of one degree", () => {
  const c = (code: string, name: string, prereq?: string): PlanCourse => ({ code, name, prereq, groups: [] });
  const catalog = [c("01040001", "Calculus"), c("02340001", "Algorithms", "01040001"), c("02360001", "Advanced ML", "02340001"), c("02360002", "Deep learning", "02360001 ו-02340001"), c("02360003", "Vision", "02340009")];
  const bachelor = new Set(["01040001", "02340001"]), other = (code: string) => (bachelor.has(code) ? "b" : undefined);
  it("shows only its courses, and a course passed in the other degree still opens the next one", () => {
    const g = buildGraph({ basket: [catalog[2]], catalog, has: (x) => bachelor.has(x), other });
    expect(g.nodes.map((n) => n.code).sort()).toEqual(["02360001", "02360002"]);
    expect(g.nodes.find((n) => n.code === "02360002")!.status).toBe("open");
    expect(g.elsewhere).toContainEqual({ to: "02360001", code: "02340001", name: "Algorithms", degree: "b", done: true });
    expect(g.edges.every((e) => !bachelor.has(e.from))).toBe(true);
  });
  it("not passed yet: locked, and marked as taken now when it is", () => {
    const has = () => false;
    expect(buildGraph({ basket: [catalog[2]], catalog: [...catalog, c("02360004", "X", "02340001 ו-02360001")], has, other }).nodes.find((n) => n.code === "02360004")!.status).toBe("locked");
    const both = buildGraph({ basket: [catalog[1], catalog[2]], catalog, has, other });
    expect(both.nodes.map((n) => n.code)).not.toContain("02340001"); expect(both.nodes.find((n) => n.code === "02360002")!.status).toBe("open"); expect(both.elsewhere[0].done).toBe(false);
  });
  it("without a filter the graph is as before", () => { const g = buildGraph({ basket: [catalog[2]], catalog, has: (x) => bachelor.has(x) }); expect(g.nodes.map((n) => n.code)).toContain("02340001"); expect(g.elsewhere).toEqual([]); });
});
