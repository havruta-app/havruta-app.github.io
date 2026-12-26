import { existsSync, readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { courseGrade, solveRequiredFinalExam } from "../src/grades/scheme";

type P = { weight: number; score: number | null; magen: boolean };
const box: Record<string, unknown> = {}; runInNewContext(readFileSync("public/tools/tools.js", "utf8"), box);
const calc = box.HavrutaCalc as {
  grade(p: P[], e: number, min: number | null): { value: number | null; failed?: boolean }; need(p: P[], t: number, min: number | null): number | null;
  average(r: { credits: number; grade: number | null }[]): { value: number | null; credits: number }; needAverage(a: number, c: number, t: number, l: number): number;
  plan(t: string[], a: Date, b: Date): { date: Date; topics: string[]; review: boolean }[]; ics(d: unknown[], t: (x: unknown) => string): string;
};
const engine = (p: P[]) => p.map((x, i) => ({ id: `${i}`, weight: x.weight, score: x.score, rule: x.magen ? "protective" as const : "mandatory" as const }));

describe("public calculators", () => {
  it("give the same grades as the app", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let k = 0; k < 400; k++) {
      const p: P[] = Array.from({ length: 1 + rnd(3) }, () => ({ weight: 5 + rnd(25), score: rnd(6) ? rnd(101) : null, magen: !!rnd(2) }));
      const e = rnd(101), min = rnd(2) ? 55 : null, target = 40 + rnd(60);
      expect(calc.grade(p, e, min).value!).toBeCloseTo(courseGrade(engine(p), e, min ?? undefined).final!, 8);
      const need = calc.need(p, target, min), real = solveRequiredFinalExam(engine(p), target, min ?? undefined)!;
      if (real.requiredExam === null) expect(need).toBeNull();
      else { expect(need!).toBeGreaterThanOrEqual(real.requiredExam - 1e-6); expect(need! - real.requiredExam).toBeLessThan(0.1 + 1e-6); }
    }
  });
  it("match the examples written on the pages", () => {
    expect(calc.grade([{ weight: 15, score: 92, magen: true }, { weight: 25, score: 70, magen: true }], 78, null).value).toBeCloseTo(80.1, 6);
    expect(calc.need([{ weight: 20, score: 90, magen: false }], 80, null)).toBe(77.5);
    const a = calc.average([{ credits: 5, grade: 78 }, { credits: 3.5, grade: 91 }, { credits: 2, grade: 85 }]);
    expect(a.value).toBeCloseTo(83.667, 2); expect(calc.needAverage(a.value!, a.credits, a.value!, 20)).toBeCloseTo(a.value!, 6);
  });
  it("a plan holds every topic in order, ends the day before the exam and leaves time for past exams", () => {
    for (const [n, days] of [[5, 14], [20, 6], [3, 1], [1, 30]]) {
      const topics = Array.from({ length: n }, (_, i) => `t${i}`), d = calc.plan(topics, new Date(2026, 9, 20, 15), new Date(2026, 9, 20 + days));
      expect(d).toHaveLength(days); expect(d.flatMap((x) => x.topics).join()).toBe(topics.join());
      expect(d.at(-1)!.review).toBe(days > 1); expect(d.filter((x) => x.review).flatMap((x) => x.topics)).toHaveLength(0);
    }
    const f = calc.ics(calc.plan(["א, ב; ג".repeat(12)], new Date(2026, 0, 1), new Date(2026, 0, 3)), (x) => (x as { topics: string[] }).topics.join() || "r");
    expect(f.match(/BEGIN:VEVENT/g)).toHaveLength(2); for (const l of f.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
  });
});

describe("public pages", () => {
  const files = readdirSync("public/tools").filter((f) => f.endsWith(".html")), map = readFileSync("public/sitemap.xml", "utf8"), site = "https://havruta-app.github.io/";
  it("each has its own title and text, and links that exist", () => {
    const titles = new Set<string>(), descs = new Set<string>();
    for (const f of files) {
      const h = readFileSync(`public/tools/${f}`, "utf8"), url = `${site}tools/${f === "index.html" ? "" : f.slice(0, -5)}`;
      const title = h.match(/<title>(.+)<\/title>/)![1], desc = h.match(/name="description" content="([^"]+)"/)![1];
      titles.add(title); descs.add(desc); expect(desc.length, f).toBeGreaterThan(70); expect(desc.length, f).toBeLessThan(170);
      expect(h).toContain(`rel="canonical" href="${url}"`); expect(map).toContain(`<loc>${url}</loc>`); expect(h.match(/<h1>/g)).toHaveLength(1);
      expect(h).not.toMatch(/undefined|goatcounter|localStorage/);
      for (const [, l] of h.matchAll(/(?:src|href)="(\.\.?\/[^"?#]*)/g)) { const p = `public/tools/${l}`; expect(l === "../" || l === "./" || existsSync(p) || existsSync(`${p}.html`), `${f} ${l}`).toBe(true); }
    }
    expect(titles.size).toBe(files.length); expect(descs.size).toBe(files.length);
  });
});
