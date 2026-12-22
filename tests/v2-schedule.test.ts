import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, solve, type PlanCourse } from "../src/schedule/model";
import { commonWindows, maskFromB64, maskFromBusy, maskToB64 } from "../src/schedule/freeWindows";
import { blockedBy, buildGraph, edgesOf, parsePrereq } from "../src/schedule/prereqGraph";
import { cleanCatalog, dayOf, parseCatalogText, withIndex } from "../src/schedule/catalogSchema";
import { decodeItem, encodeItem } from "../src/share/codec";
import { demoCatalog, DEMO_BASKET } from "../src/demo/catalog";

const c = (code: string, groups: [number, number, number, string?][][], x: Partial<PlanCourse> = {}): PlanCourse =>
  ({ code, name: code, groups: groups.map((g, i) => ({ id: String(i + 1), lessons: g.map(([day, start, end, type = "הרצאה"]) => ({ type, day, start, end })) })), ...x });

describe("generator", () => {
  const a = c("1", [[[0, 600, 720]]]), b = c("2", [[[0, 660, 780]]]);
  it("leaves out an elective that doesn't fit, and keeps one that does", () => {
    expect(solve([a, b], DEFAULT_PREFS).options).toHaveLength(0);
    const r = solve([a, b], { ...DEFAULT_PREFS, optional: ["2"] }).options[0];
    expect(r.skip).toEqual(["2"]); expect(r.picks).toEqual({ "1": "1" });
    expect(solve([a, c("3", [[[1, 600, 700]]])], { ...DEFAULT_PREFS, optional: ["3"] }).options[0].skip).toEqual([]);
  });
  it("lets lectures overlap only when allowed, and never tutorials", () => {
    expect(solve([a, b], { ...DEFAULT_PREFS, allowOverlap: true }).options[0].overlap).toBe(60);
    expect(solve([a, c("4", [[[0, 660, 780, "תרגול"]]])], { ...DEFAULT_PREFS, allowOverlap: true }).options).toHaveLength(0);
  });
  it("reports the shortest gap between Moed A exams", () => {
    const r = solve([c("1", [[[0, 600, 720]]], { examA: "2027-07-01" }), c("2", [[[1, 600, 720]]], { examA: "2027-07-03" })], DEFAULT_PREFS).options[0];
    expect(r.examGapMin).toBe(2);
  });
  it("stops on a basket of dead ends instead of hanging", () => {
    // 14 courses, 8 groups each, on 13 usable slots: no timetable exists.
    const many = Array.from({ length: 14 }, (_, i) => c(String(i), Array.from({ length: 8 }, (_, k): [number, number, number][] => { const s = (i + k) % 13; return [[s % 5, 480 + 60 * Math.floor(s / 5), 540 + 60 * Math.floor(s / 5)]]; })));
    const t0 = Date.now(), r = solve(many, DEFAULT_PREFS, {}, { cap: 5000 });
    expect(r.options).toHaveLength(0); expect(r.complete).toBe(false); expect(Date.now() - t0).toBeLessThan(3000);
  });
  it("a locked elective is not dropped", () => {
    expect(solve([a, b], { ...DEFAULT_PREFS, optional: ["2"] }, { "2": "1" }).options).toHaveLength(0);
  });
});

describe("free windows", () => {
  it("round-trips a week through a link and finds the shared hours", async () => {
    const mine = maskFromBusy([{ day: 2, start: 480, end: 750 }, { day: 2, start: 870, end: 1320 }]);
    const d = await decodeItem(await encodeItem({ v: 1, t: "free", title: "", name: "נועה", mask: maskToB64(mine) }));
    expect(d.t).toBe("free");
    const back = maskFromB64((d as { mask: string }).mask)!;
    expect([...back]).toEqual([...mine]);
    const w = commonWindows([mine, maskFromBusy([{ day: 0, start: 480, end: 1320 }])]).filter((x) => x.day === 2);
    expect(w).toEqual([{ day: 2, start: 750, end: 870, free: 2, total: 2 }]);
  });
  it("rejects broken masks", () => { expect(maskFromB64("x")).toBeNull(); expect(maskFromB64("<script>".repeat(4))).toBeNull(); });
  it("'almost' lists only times when exactly one person is busy", () => {
    const free = maskFromBusy([]), busy = maskFromBusy([{ day: 1, start: 600, end: 660 }]);
    expect(commonWindows([free, free, busy], { almost: true })).toEqual([{ day: 1, start: 600, end: 660, free: 2, total: 3, who: 2 }]);
    const a = maskFromBusy([{ day: 0, start: 480, end: 540 }]), b = maskFromBusy([{ day: 0, start: 540, end: 600 }]);
    expect(commonWindows([a, b, free], { almost: true }).map((w) => [w.start, w.end, w.who])).toEqual([[480, 540, 0], [540, 600, 1]]);
  });
});

describe("prerequisites", () => {
  it("parses and/or groups", () => {
    expect(parsePrereq("(01040019 ו-02340112) או 01040036")).toEqual({ op: "or", kids: [{ op: "and", kids: [{ code: "01040019" }, { code: "02340112" }] }, { code: "01040036" }] });
    expect(edgesOf("02340129 ו-(02340218 או 02340247)")).toEqual([{ code: "02340129", kind: "and" }, { code: "02340218", kind: "or" }, { code: "02340247", kind: "or" }]);
    expect(parsePrereq("")).toBeNull();
  });
  const catalog = [c("11111", []), c("22222", [], { prereq: "11111" }), c("33333", [], { prereq: "11111 או 44444" }), c("44444", [])];
  const base = { basket: [catalog[0]], catalog, has: (x: string) => x === "44444" };
  it("places a course after what it needs", () => {
    const g = buildGraph(base); const at = (x: string) => g.nodes.find((n) => n.code === x)!;
    expect(at("22222").layer).toBeGreaterThan(at("11111").layer); expect(at("22222").status).toBe("open");
  });
  it("blocks only courses with no other way in", () => { expect(blockedBy("11111", base).map((x) => x.code)).toEqual(["22222"]); });
  it("a cycle in the data does not hang", () => {
    const cyc = [c("11111", [], { prereq: "22222" }), c("22222", [], { prereq: "11111" })];
    expect(buildGraph({ basket: cyc, catalog: cyc, has: () => false }).nodes).toHaveLength(2);
  });
});

describe("catalog import", () => {
  it("reads a pasted table, including reversed hours", () => {
    const r = parseCatalogText("קוד;שם\n10203; סטטיסטיקה; 1; הרצאה; א'; 12:00-10:00; חדר 5; ד״ר כהן; 2027-07-01\n10203; סטטיסטיקה; 1; תרגול; יום ג; 14:00-15:00");
    expect(r.skipped).toBe(1); expect(r.courses).toHaveLength(1);
    expect(r.courses[0].groups[0].lessons.map((l) => [l.day, l.start, l.end])).toEqual([[0, 600, 720], [2, 840, 900]]);
    expect(r.courses[0].examA).toBe("2027-07-01");
  });
  it("reads comma-separated files with quotes, and keeps group ids safe for links", () => {
    const r = parseCatalogText('10203,"Stats, intro",1:2,הרצאה,א,10:00-12:00\n5,מבוא לתנ"ך,1,הרצאה,ב,10:00-12:00');
    expect(r.courses.map((c) => c.name)).toEqual(["Stats, intro", 'מבוא לתנ"ך']); expect(r.courses[0].groups[0].id).toBe("1-2");
  });
  it("drops malformed courses from JSON", () => {
    expect(cleanCatalog([{ code: "1", name: "" }, null, { code: "<b>", name: "x" }, { code: "5", name: "ok", groups: [{ lessons: [{ day: 9, start: 1, end: 2 }] }] }])).toHaveLength(1);
    expect(parseCatalogText("{bad").courses).toEqual([]);
  });
  it("understands day names", () => { expect(["א", "יום ב׳", "Wednesday", "x"].map(dayOf)).toEqual([0, 1, 3, null]); });
  it("merges the published index into the registry", () => {
    const l = withIndex({ institutions: [{ id: "huji", status: "live", lastUpdated: "2026-12-21", semesters: [{ id: "2027.1", courseCount: 5 }] }, { id: "evil" }] });
    expect(l.find((e) => e.id === "huji")?.lastUpdated).toBe("2026-12-21"); expect(l.some((e) => e.id === "evil")).toBe(false);
  });
  it("the demo catalog gives a working timetable", () => {
    const cs = demoCatalog(false).filter((x) => DEMO_BASKET.includes(x.code));
    expect(solve(cs, DEFAULT_PREFS).options.length).toBeGreaterThan(1);
  });
});
