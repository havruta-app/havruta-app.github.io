import { describe, expect, it } from "vitest";
import { TONES, assignTones, planTones, setCourseTones, toneOf, toneVars } from "../src/components/ui/palette";
import { currentSemester, teachingWeek } from "../src/util/semester";
import { averageChange } from "../src/grades/overview";
import { GROUP_COLORS, GROUP_ICONS } from "../src/social/groupLook";
import { more } from "../src/components/ui/moreIcons";
import { readFileSync } from "fs";

describe("course colors", () => {
  const names = ["חדו״א 1", "אלגברה", "מבני נתונים", "פיזיקה 1", "מבוא למדמ״ח", "הסתברות"];
  it("gives up to six courses six different colors, in any order", () => {
    const a = assignTones(names), b = assignTones([...names].reverse());
    expect(new Set(a.values()).size).toBe(TONES.length);
    for (const n of names) expect(b.get(n)).toBe(a.get(n));
  });
  it("spreads evenly when there are more courses than colors", () => {
    const count = new Map<string, number>();
    for (const t of assignTones([...names, "a", "b", "c", "d", "e", "f"]).values()) count.set(t, (count.get(t) ?? 0) + 1);
    expect([...count.values()]).toEqual([2, 2, 2, 2, 2, 2]);
  });
  it("finds a course by hash, name or code, and the timetable keeps that color", () => {
    setCourseTones(names.map((n, i) => ({ courseHash: `h${i}`, fullname: n, courseCode: `10${i}` })));
    names.forEach((n, i) => { expect(toneOf(n)).toBe(toneOf(`h${i}`)); expect(toneOf(`10${i}`)).toBe(toneOf(n)); });
    expect(planTones(["102", "999"]).get("102")).toBe(toneOf("102"));
    expect(planTones(["102", "999"]).get("999")).not.toBe(toneOf("102"));
    setCourseTones([]);
  });
  it("carries a light and a dark value in each variable", () => {
    for (const v of Object.values(toneVars("sky"))) expect(v).toMatch(/^var\(--L,#[0-9a-f]+\)var\(--D,#[0-9a-f]+\)$/);
  });
});

describe("icon names", () => {
  const known = new Set([...readFileSync("src/components/ui/AppIcons.tsx", "utf8").matchAll(/^  (\w+): "M/gm)].map((m) => m[1]).concat(Object.keys(more)));
  // The writing studio has more of its own, and uses these as well.
  const studio = new Set([...readFileSync("src/pdf-studio/icons.tsx", "utf8").matchAll(/^ {2}(\w+): "M/gm)].map((m) => m[1]));
  const files = import.meta.glob("../src/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  it("every icon named in the code exists", () => {
    const missing: string[] = [];
    for (const [f, s] of Object.entries(files)) for (const m of s.matchAll(/(?:<AppIcon n=|<IconBadge n=|\bicon: |\bicon=)"([^"]+)"/g)) if (!known.has(m[1]) && !(f.includes("/pdf-studio/") && studio.has(m[1])) && !m[1].endsWith(".svg")) missing.push(`${f}: ${m[1]}`);
    expect(missing).toEqual([]);
  });
  it("group colors and icons have a spoken name in both languages", () => {
    for (const l of ["he", "en"]) {
      const g = JSON.parse(readFileSync(`src/i18n/${l}.json`, "utf8")).groups;
      for (const c of GROUP_COLORS) expect(g.colors[c.id], `${l} ${c.id}`).toBeTruthy();
      for (const i of GROUP_ICONS) expect(g.icons[i], `${l} ${i}`).toBeTruthy();
    }
  });
});

describe("where in the semester we are", () => {
  it("takes the latest semester of the current academic year", () => {
    const c = (semester?: string) => ({ semester }) as { semester: string };
    expect(currentSemester([c("2025B"), c("2026A"), c(undefined), c("unknown")], new Date(2026, 11, 22))).toBe("2026A");
    expect(currentSemester([c("2026A"), c("2026B")], new Date(2027, 3, 1))).toBe("2026B");
    expect(currentSemester([c("2024A")], new Date(2026, 11, 22))).toBeUndefined();
    // Moodle already lists next semester's courses in December
    expect(currentSemester([c("2026A"), c("2026B")], new Date(2026, 11, 22))).toBe("2026A");
    expect(currentSemester([c("2026B")], new Date(2026, 11, 22))).toBeUndefined();
  });
  it("counts weeks from the week classes start, and says nothing without dates", () => {
    const k = [{ from: "2026-10-20", until: "2027-01-20" }];
    expect(teachingWeek(k, new Date(2026, 9, 20))).toBe(1);
    expect(teachingWeek(k, new Date(2026, 9, 25))).toBe(2);
    expect(teachingWeek(k, new Date(2026, 9, 1))).toBeNull();
    expect(teachingWeek([{}], new Date(2026, 9, 25))).toBeNull();
    expect(teachingWeek([{ ...k[0], deleted: true } as never], new Date(2026, 9, 25))).toBeNull();
  });
});

describe("average change", () => {
  const m = (semester: string, grade: number, credits = 4) => ({ id: semester + grade, name: "x", credits, grade, semester });
  it("compares with the semester before, and is empty when there is only one", () => {
    expect(averageChange([], [m("2025A", 80)])).toBeNull();
    expect(averageChange([], [m("2025A", 80), m("2025B", 90)])).toBeCloseTo(5);
  });
});
