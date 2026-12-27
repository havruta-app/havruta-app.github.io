/** The connect list: right address for the year, no password form, and what is not confirmed says so. */
import { describe, expect, it } from "vitest";
import { academicYY, INSTITUTIONS, institutionById, moodleRoot, resolveBaseUrl, siteYear } from "../src/moodle/institutions";

const at = (id: string, yy: string) => resolveBaseUrl(institutionById(id)!, yy);
describe("institution addresses", () => {
  it("builds each site's own way of naming a year", () => {
    expect([at("il-huji", "26"), at("il-huji", "25"), at("il-huji", "99")]).toEqual(["https://moodle.huji.ac.il/2026-27", "https://moodle.huji.ac.il/2025-26", "https://moodle.huji.ac.il/2099-00"]);
    expect([at("il-runi", "26"), at("il-runi", "25")]).toEqual(["https://moodle.runi.ac.il/2027", "https://moodle.runi.ac.il/2026"]);
    expect([at("il-tau", "26"), at("il-technion", "26"), at("il-haifa", "26")]).toEqual(["https://moodle.tau.ac.il/2026", "https://moodle26.technion.ac.il", "https://mw26.haifa.ac.il"]);
  });
  it("moves to the next year by itself every September", () => {
    const on = (id: string, d: Date) => resolveBaseUrl(institutionById(id)!, academicYY(d));
    expect([new Date(2027, 7, 20), new Date(2027, 9, 20)].map((d) => [on("il-runi", d), on("il-huji", d)])).toEqual([["https://moodle.runi.ac.il/2027", "https://moodle.huji.ac.il/2026-27"], ["https://moodle.runi.ac.il/2028", "https://moodle.huji.ac.il/2027-28"]]);
    expect([institutionById("il-runi")!.verified, institutionById("il-ariel")!.baseUrl, institutionById("il-ono")!.baseUrl]).toEqual([true, "", ""]);
  });
  it("reads the year back from the address", () => {
    expect([siteYear("il-huji", "https://moodle.huji.ac.il/2025-26/"), siteYear("il-runi", "https://moodle.runi.ac.il/2027"), siteYear("il-huji", "https://moodle.huji.ac.il")]).toEqual(["2025", "2027", null]);
  });
  it("offers no password sign-in anywhere, and only https addresses", () => {
    for (const i of INSTITUTIONS) { expect(i.auth, i.id).not.toContain("password"); if (i.baseUrl) expect(new URL(resolveBaseUrl(i)).protocol).toBe("https:"); else expect(i.verified, i.id).toBe(false); }
    expect(INSTITUTIONS.filter((i) => i.sessionOnly).map((i) => i.id)).toEqual(["il-openu"]);
  });
  it("finds the Moodle from any page in it", () => {
    expect(["https://m.x.ac.il/moodle/course/view.php?id=5", "https://m.x.ac.il/my/", "https://m.x.ac.il/2027/login/index.php", "https://m.x.ac.il/2026-27/", "https://m.x.ac.il/mymoodle", "https://", "abc"].map(moodleRoot))
      .toEqual(["https://m.x.ac.il/moodle", "https://m.x.ac.il", "https://m.x.ac.il/2027", "https://m.x.ac.il/2026-27", "https://m.x.ac.il/mymoodle", "https://", "abc"]);
  });
});
