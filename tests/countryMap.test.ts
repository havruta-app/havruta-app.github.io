import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLLEGE_IDS, CAMPUS_IDS } from "../src/campus/types";
import { grouped, tilt, untilt, type Pin } from "../src/landing/country";
import { PLACES_LIST, search } from "../src/landing/CountryMap";
import { INSTITUTIONS } from "../src/moodle/institutions";
import map from "../src/landing/places.json";

const pin = (id: string, x: number, y: number): Pin => ({ id, x, y, ready: false, name: id, sites: [[x, y, ""]] });
const inside = (x: number, y: number) => { const o = map.outline; let on = false; for (let i = 0, j = o.length - 2; i < o.length; j = i, i += 2) if (o[i + 1] > y !== o[j + 1] > y && x < ((o[j] - o[i]) * (y - o[i + 1])) / (o[j + 1] - o[i + 1]) + o[i]) on = !on; return on; };

describe("the map of the opening screen", () => {
  it("has every institution Havruta knows in Israel, inside the outline, with a campus map behind it", () => {
    const ids = PLACES_LIST.map((p) => p.id).sort();
    expect(ids).toEqual([...CAMPUS_IDS, ...COLLEGE_IDS].sort());
    for (const i of INSTITUTIONS.filter((x) => x.country === "IL")) expect(ids).toContain(i.id.slice(3));
    for (const [id, sites] of Object.entries(map.places)) { expect(existsSync(`public/campus-packs/${id}/map.json`), id).toBe(true); expect(inside(sites[0][0] as number, sites[0][1] as number), id).toBe(true); }
    for (const p of PLACES_LIST) expect(p.he && p.en).toBeTruthy();
  });
  it("finds by name, city, campus and in both languages", () => {
    expect([...search("טכניון").keys()]).toEqual(["technion"]);
    expect([...search("Ben-Gurion").keys()]).toEqual(["bgu"]);
    expect([...search("בן גוריון").keys()]).toEqual(["bgu"]);
    for (const q of ["ירושלים", "Jerusalem"]) expect([...search(q).keys()].sort()).toEqual(["bezalel", "dyellin", "hadassah", "huji", "jce", "jct"].sort());
    expect(search("חיפה").get("openu")).toBeGreaterThan(0); // its campus at the port, not the one in Ra'anana
    expect(search("חיפה").get("haifa")).toBe(0);
    expect(search("hogwarts").size).toBe(0);
    expect(search("  ").size).toBe(PLACES_LIST.length);
  });
  it("puts close pins together and never loses one", () => {
    const g = grouped([pin("a", 0, 0), pin("b", 1, 0), pin("c", 50, 0)], 5);
    expect(g.map((x) => x.pins.map((p) => p.id))).toEqual([["a", "b"], ["c"]]);
    expect(g[0].x).toBe(0.5);
    for (const km of [0.1, 3, 30, 1000]) expect(grouped(PLACES_LIST.map((p, i) => pin(p.id, i * 7 % 60, i * 13 % 90)), km).flatMap((x) => x.pins)).toHaveLength(PLACES_LIST.length);
  });
  it("goes to the tilted plane and back", () => {
    for (const yaw of [-2, 0, 0.7, 3]) { const [u, v] = tilt(12, -40, yaw, 0.78), [x, y] = untilt(u, v, yaw, 0.78); expect(x).toBeCloseTo(12); expect(y).toBeCloseTo(-40); }
  });
});
