// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadPack } from "../src/campus/registry";
import { CAMPUS_IDS } from "../src/campus/types";
// @ts-expect-error plain JavaScript tools
import * as sync from "../tools/campus-sync/run.mjs";
// @ts-expect-error plain JavaScript tools
import * as canary from "../tools/campus-sync/canary.mjs";

const source = { name: "S", url: "https://s.example", license: "x" };
const row = (sem = "2025a") => [sem, "final", 100, 90, 75, 78, 10, 100, 0];
const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(10000 + i), [row()]]));
const adapter = (courses: object) => async () => ({ collect: async () => ({ source, courses: structuredClone(courses) }) });
const now = new Date("2026-12-23T00:00:00Z"), log = () => {};
const file = (root: string, id: string) => JSON.parse(readFileSync(join(root, id, "histograms.json"), "utf8"));

describe("campus sync", () => {
  it("one broken campus does not touch the others or its own last good file", async () => {
    const root = mkdtempSync(join(tmpdir(), "cs-"));
    await sync.run({ root, now, log, adapters: { technion: adapter(many(10)), tau: adapter(many(10)) } });
    const m = await sync.run({ root, now: new Date("2027-01-01"), log, adapters: { technion: adapter(many(12)), tau: async () => { throw new Error("down\nsecret stack"); } } });
    expect(Object.keys(file(root, "technion").courses)).toHaveLength(12);
    expect(Object.keys(file(root, "tau").courses)).toHaveLength(10);
    expect(m.packs.tau).toEqual({ status: "stale", lastSuccessAt: "2026-12-23", courses: 10, lastError: "down" });
    expect(m.packs.technion).toMatchObject({ status: "ok", lastSuccessAt: "2027-01-01" });
    expect(m.packs.huji).toEqual({ status: "no-source" });
  });
  it("refuses under half the rows, broken rows, and semesters from the future", async () => {
    const root = mkdtempSync(join(tmpdir(), "cs-"));
    await sync.run({ root, now, log, adapters: { tau: adapter({ ...many(10), "99999": [row("2030a")] }) } });
    expect(Object.keys(file(root, "tau").courses)).toHaveLength(10);
    expect((await sync.run({ root, now, log, adapters: { tau: adapter(many(4)) } })).packs.tau.status).toBe("stale");
    expect((await sync.run({ root, now, log, adapters: { tau: adapter({ ...many(20), "12345": [["2025a", "final", 3, 1, 1, 1, 1, 1, 0]] }) } })).packs.tau.status).toBe("stale");
    expect(Object.keys(file(root, "tau").courses)).toHaveLength(10);
  });
  it("with no good file yet, a failure publishes nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "cs-")); mkdirSync(join(root, "tau")); writeFileSync(join(root, "tau", "x"), "");
    expect((await sync.run({ root, now, log, adapters: { tau: adapter({}) } })).packs.tau.status).toBe("failed");
    expect(existsSync(join(root, "tau", "histograms.json"))).toBe(false);
  });
});

describe("campus canary", () => {
  it("looks at every outside link of every pack", async () => {
    for (const id of CAMPUS_IDS) {
      const p = await loadPack(id), want = [...p.campusShortcuts.map((s) => s.url), ...p.externalPortals.map((e) => e.example)].filter((u) => u.startsWith("https:"));
      expect([...canary.linksOf(id)].sort()).toEqual([...new Set(want)].sort());
    }
  });
  it("calls a link broken only on a clear answer", async () => {
    const st = (status: number) => canary.checkLink("https://x.example", async () => new Response(null, { status })).then((r: { state: string }) => r.state);
    expect(await Promise.all([200, 404, 410, 403, 503].map(st))).toEqual(["ok", "broken", "broken", "unclear", "unclear"]);
    const er = (code: string) => canary.checkLink("https://x.example", async () => { throw Object.assign(new Error("x"), { cause: { code } }); }).then((r: { state: string }) => r.state);
    expect([await er("ENOTFOUND"), await er("ETIMEDOUT")]).toEqual(["broken", "unclear"]);
  });
  it("the selectors read every sample page, and a broken rule is noticed", async () => {
    for (const id of CAMPUS_IDS) expect(await canary.checkSelectors(id)).toEqual([]);
    const s = JSON.parse(readFileSync("public/campus-packs/selectors.json", "utf8"));
    s.portals.webwork.rows = [".nothing"];
    expect(await canary.checkSelectors("technion", s)).toHaveLength(1);
  });
  it("opens an issue on the second failure, updates it only when the problems change, and closes it on recovery", () => {
    const calls: string[][] = [], run = (...a: string[]) => { calls.push(a); return "[]"; };
    expect(canary.decide(0, ["a"], null)).toEqual({ count: 1, action: "none" });
    expect(canary.decide(1, ["a"], null)).toEqual({ count: 2, action: "open" });
    const open = { number: 7, body: canary.bodyOf("tau", ["a"], []) };
    expect(canary.decide(2, ["a"], open).action).toBe("none");
    expect(canary.decide(2, ["b"], open).action).toBe("update");
    expect(canary.decide(3, [], open)).toEqual({ count: 0, action: "close" });
    expect(canary.decide(1, [], null)).toEqual({ count: 0, action: "none" });
    canary.act("tau", "open", null, ["`@everyone <img src=x>"], [], run);
    expect(calls.at(-1)!.slice(0, 2)).toEqual(["issue", "create"]);
    expect(calls.at(-1)!.join(" ")).toContain("campus-pack-drift");
    expect(calls.at(-1)!.at(-1)).not.toMatch(/@everyone|<img/);
    canary.act("tau", "close", open, [], [], run);
    expect(calls.slice(-2).map((c) => c.slice(0, 3))).toEqual([["issue", "comment", "7"], ["issue", "close", "7"]]);
  });
  it("both workflows ask for the smallest permissions and never use a person's secret", () => {
    const y = (n: string) => readFileSync(`.github/workflows/${n}.yml`, "utf8");
    expect(y("sync-campus-packs")).toMatch(/permissions:\n {2}contents: write[^\n]*\n {2}actions: write/);
    expect(y("campus-health-canary")).toMatch(/permissions:\n {2}contents: write[^\n]*\n {2}issues: write/);
    for (const n of ["sync-campus-packs", "campus-health-canary"]) expect(y(n)).not.toMatch(/secrets\./);
  });
});
