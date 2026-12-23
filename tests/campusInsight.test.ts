import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loadReviews, mentions, rating, readReviews } from "../src/campus/cfReviews";
import { findBuilding, matches, readMap } from "../src/campus/mapData";
import { headline, lecturersOf, lecturerStats, readStaff, sameName, type Staff } from "../src/campus/staff";
import { CAMPUS_IDS, COLLEGE_IDS, type Histograms } from "../src/campus/types";
// @ts-expect-error plain JS
import { buildStaff as technionStaff } from "../tools/campus-sync/adapters/technion.mjs";
// @ts-expect-error plain JS
import { buildStaff as tauStaff } from "../tools/campus-sync/adapters/tau.mjs";
// @ts-expect-error plain JS
import { checkStaff, packStaff } from "../tools/campus-sync/schema.mjs";

const json = (p: string) => JSON.parse(readFileSync(`public/campus-packs/${p}`, "utf8"));
const h = (courses: Histograms["courses"]) => ({ v: 1, id: "tau", courses }) as unknown as Histograms;

describe("lecturers of past semesters", () => {
  it("knows a name in either order, with any title", () => {
    expect(sameName('ד"ר נעמה בן דוד', "בן דוד נעמה")).toBe(true);
    expect(sameName("פרופ' טלגם-כהן ענבל", "ענבל טלגם כהן")).toBe(true);
    expect(sameName("כהן דנה", "כהן יוסי")).toBe(false);
    expect(sameName('ד"ר כהן', "פרופ' לוי")).toBe(false);
  });
  it("prefers a lecturer's own groups, and says when it is the whole course", () => {
    const hist = h({ "12345678": [["2024a", "final", 100, 90, 80, null, null, null, 0], ["2023a", "final", 100, 90, 70, null, null, null, 0]] } as unknown as Histograms["courses"]);
    const s: Staff = { v: 1, id: "tau", updatedAt: "", names: ["לוי דן", "כהן דנה"], courses: { "12345678": { "2024a": [0, 1], "2023a": [1] } }, groups: { "12345678": [[0, "2024a", 40, 85]] } };
    expect(lecturerStats(hist, s, "12345678", 'ד"ר דן לוי')).toEqual({ semesters: ["2024a"], mean: 85, kind: "own", course: 75 });
    expect(lecturerStats(hist, s, "12345678", "דנה כהן")).toEqual({ semesters: ["2024a", "2023a"], mean: 75, kind: "course", course: 75 });
    expect(lecturerStats(hist, s, "12345678", "אחר לגמרי")).toBeNull();
    expect(headline(hist, "12345678")).toEqual({ semester: "2024a", mean: 80, passed: 90 });
  });
  it("takes lecturers and not tutors from a timetable course", () => {
    const l = (type: string, who: string) => ({ type, who, day: 0, start: 0, end: 1 });
    expect(lecturersOf({ code: "1", name: "", groups: [{ id: "1", lessons: [l("הרצאה", 'ד"ר דן לוי'), l("תרגול", "מר יוסי כהן")] }] })).toEqual(['ד"ר דן לוי']);
    expect(lecturersOf({ code: "1", name: "", groups: [{ id: "1", lessons: [l("סדנה", "רות גל")] }] })).toEqual(["רות גל"]);
  });
  it("collects names only: no e-mail, no tutors, nothing with a number in it", () => {
    const staff = technionStaff([["02340218/202401/Staff.json", JSON.stringify([{ name: "לוי דן", email: "dan@x.example", title: "מרצה" }, { name: "כהן יוסי", title: "מתרגל" }])]], 2020);
    expect(staff).toEqual({ "02340218": { "2024a": ["לוי דן"] } });
    const d = packStaff({ id: "technion", updatedAt: "2026-01-01", staff: { "02340218": { "2024a": ["לוי דן", "a@b.example", "123456789", "<b>רע</b>"] } }, codes: new Set(["02340218"]) });
    expect(d.names).toEqual(["לוי דן", "b רע /b"]);
    checkStaff({ ...d, names: ["לוי דן", "רע"] }, "technion");
    expect(() => checkStaff({ ...d, names: ["dan@x.example", "x"] }, "technion")).toThrow();
  });
  it("reads each Tel Aviv lecturer's own group", () => {
    const g = [{ mean: 81, median: 82, distribution: [0, 0, 0, 0, 0, 5, 10, 10, 10, 5], moed: 0 }];
    const r = tauStaff({ "03682160": { "2025a": { "00": g, "01": g } } }, { "2025a": { "03682160": { groups: [{ group: "01", lecturer: "לוי דן", lessons: [{ type: "שיעור" }] }, { group: "02", lecturer: "כהן יוסי", lessons: [{ type: "תרגיל" }] }] } } }, 2020);
    expect(r.staff).toEqual({ "03682160": { "2024a": ["לוי דן"] } });
  });
  it("the published files are valid and hold no e-mail or number", () => {
    for (const id of ["technion", "tau"] as const) { const d = json(`${id}/staff.json`); checkStaff(d, id); expect(readStaff(d, id)!.names.join("|")).not.toMatch(/[@\d]/); }
  });
});

describe("CheeseFork reviews", () => {
  const post = (o: object) => ({ mapValue: { fields: o } });
  const doc = { fields: { posts: { arrayValue: { values: [
    post({ text: { stringValue: "שם המרצה: דן לוי\nמעולה" }, author: { stringValue: "someone" }, semester: { stringValue: "202401" }, generalRank: { integerValue: "5" }, difficultyRank: { integerValue: "3" }, timestamp: { integerValue: "1" } }),
    post({ text: { stringValue: "קשה\u202e" }, semester: { stringValue: "x" }, generalRank: { integerValue: "9" }, timestamp: { integerValue: "2" } }), {},
  ] } } } };
  it("reads them newest first, without the writer's name", () => {
    const l = readReviews(doc);
    expect(l.map((x) => [x.semester, x.general, x.load])).toEqual([["", 0, 0], ["2024a", 5, 3]]);
    expect(JSON.stringify(l)).not.toMatch(/someone|\u202e/);
    expect(rating(l)).toEqual({ n: 1, general: 5, load: 3 });
    for (const bad of [null, {}, { fields: { posts: {} } }, "x"]) expect(readReviews(bad)).toEqual([]);
  });
  it("finds a lecturer in the text", () => {
    expect(mentions("שם המרצה: דן לוי", 'ד"ר לוי דן')).toBe(true);
    expect(mentions("ההרצאות של פטרנק טובות", "ארז פטרנק")).toBe(true);
    expect(mentions("אצל בפטרנק", "ארז פטרנק")).toBe(true);
    expect(mentions("קורס טוב", "דן לוי")).toBe(false);
  });
  it("sends the course number only, once, and asks again after a failure", async () => {
    const get = vi.fn(async () => new Response(JSON.stringify(doc)));
    await loadReviews("02340218", get as never); await loadReviews("02340218", get as never);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]).toEqual([expect.stringMatching(/^https:\/\/firestore\.googleapis\.com\/.*\/courseFeedback\/02340218$/), expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer" })]);
    expect(await loadReviews("../x", get as never)).toEqual([]);
    expect(await loadReviews("00000001", (async () => new Response("", { status: 404 })) as never)).toEqual([]);
    const down = vi.fn(async () => new Response("", { status: 500 }));
    for (let i = 0; i < 2; i++) await expect(loadReviews("00000002", down as never)).rejects.toThrow();
    expect(down).toHaveBeenCalledTimes(2);
  });
});

describe("campus maps", () => {
  it("every campus has a whole map, with its source", () => {
    for (const id of [...CAMPUS_IDS, ...COLLEGE_IDS]) {
      const m = readMap(json(`${id}/map.json`), id)!;
      expect(m.source.name).toContain("OpenStreetMap");
      for (const s of m.sites) { expect(s.name.he && s.name.en).toBeTruthy(); expect(s.buildings.some((b) => b[0] || b[1])).toBe(true); }
      expect(new Set(m.sites.map((s) => s.id)).size).toBe(m.sites.length);
      for (const s of m.sites) for (const b of s.buildings) {
        let x = 0, y = 0; for (let i = 0; i < b[2].length; i += 2) { x += b[2][i]; y += b[2][i + 1]; expect(x >= -120 && y >= -120 && x <= s.w + 120 && y <= s.h + 120).toBe(true); }
      }
    }
    expect(existsSync("tools/campus-map/build.py")).toBe(true);
  });
  it("Haifa's city campus shows its complexes, with the streets around", () => {
    const port = readMap(json("haifa/map.json"), "haifa")!.sites.find((s) => s.id === "port")!;
    expect(port.buildings.map((b) => String(b[0]).replace(/,.*/, "")).sort()).toEqual(["בניין דילן", "מעבדות החדשנות", "מתחם עמיר"]);
    expect(port.around!.length).toBeGreaterThan(50);
    expect(port.streets!.some((s) => String(s[0]).includes("הנמל"))).toBe(true);
  });
  it("finds the building that a timetable means, or none", () => {
    const at = (id: "technion" | "tau", w: string) => { const f = findBuilding(readMap(json(`${id}/map.json`), id)!, w); return f && f.site.buildings[f.at][0]; };
    expect(at("technion", "אולמן 301")).toBe("בניין אולמן");
    expect(at("technion", 'טאוב- מדמ"ח 1')).toContain("טאוב");
    expect(at("technion", "אמדו 233")).toContain("אמאדו");
    expect(at("tau", "גילמן")).toContain("גילמן");
    expect(at("technion", "הנדסה")).toBeNull();
    expect(at("technion", "")).toBeNull();
    const m = readMap(json("technion/map.json"), "technion")!;
    expect(m.sites[0].buildings.filter((b) => matches(b, "טאו")).length).toBeGreaterThan(0);
  });
});
