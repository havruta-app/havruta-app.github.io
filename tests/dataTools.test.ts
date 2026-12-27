/** The weekly timetable data: the index skips semesters without a file, builds are not started, and a stuck collector is stopped. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = () => mkdtempSync(path.join(tmpdir(), "havruta-data-"));
const put = (root: string, f: string, v: unknown) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), JSON.stringify(v)); };
const index = (root: string) => { const out = dir(); execFileSync("node", ["tools/build-catalog-index.mjs", root, out], { stdio: "pipe" }); return (JSON.parse(readFileSync(path.join(out, "index.json"), "utf8")) as { institutions: { id: string; semesters: { id: string; courseCount: number; semesterStartDate?: string }[] }[] }).institutions; };

describe("catalog index", () => {
  it("lists the Tel Aviv semesters that have a file, whatever else info.json names", () => {
    const root = dir();
    put(root, "tau/info.json", { semesters: { "2000a": {}, "2026b": {}, "2027a": { startDate: "October 18, 2026 00:00:00", endDate: "January 18, 2027 00:00:00" }, "2027b": {} } });
    put(root, "tau/courses-2026b.json", { a: {} }); put(root, "tau/courses-2027a.json", { a: {}, b: {} });
    expect(index(root)).toMatchObject([{ id: "tau", semesters: [{ id: "2026b", courseCount: 1 }, { id: "2027a", courseCount: 2, semesterStartDate: "2026-10-18" }] }]);
  });
  it("leaves a source out when none of its semesters has a file", () => {
    const root = dir(); put(root, "tau/info.json", { semesters: { "2000a": {} } });
    put(root, "technion/last_semesters.json", [{ year: 2026, semester: 200 }, { year: 2025, semester: 201 }]); put(root, "technion/courses_2026_200.json", [1, 2, 3]);
    expect(index(root).map((x) => [x.id, x.semesters.map((s) => s.courseCount)])).toEqual([["technion", [3]]]);
  });
});

it("commits to the data branch begin with the mark that skips a build", () => {
  expect(readFileSync("tools/publish-data.sh", "utf8")).toMatch(/commit -q -m "\[skip ci\] /);
});

describe("a collector runs only while it makes progress", () => {
  const run = (minutes: string, cmd: string) => spawnSync("tools/while-moving.sh", [dir(), minutes, "bash", "-c", cmd], { env: { ...process.env, WATCH_EVERY: "1" }, encoding: "utf8", timeout: 20_000 });
  it("passes on how it ended", () => { expect(run("1", "exit 0").status).toBe(0); expect(run("1", "exit 3").status).toBe(3); });
  it("is stopped when nothing new comes", () => { const r = run("0", "exec sleep 15"); expect(r.status).toBe(1); expect(r.stdout).toContain("no new page"); });
}, 30_000);
