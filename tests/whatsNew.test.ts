import { existsSync, readFileSync, statSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import he from "../src/i18n/he.json";
import en from "../src/i18n/en.json";
const exists = vi.fn(async () => false), demo = vi.fn(() => false);
vi.mock("../src/crypto/vault", () => ({ vault: { exists: () => exists() } }));
vi.mock("../src/demo/mode", () => ({ isDemo: () => demo() }));
import { markSeen, newer, RELEASE, unseenSince } from "../src/version/seen";
import { RELEASES, releasesSince } from "../src/version/releases";

const store = new Map<string, string>();
beforeEach(() => { store.clear(); exists.mockResolvedValue(false); demo.mockReturnValue(false); vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }); });

describe("what's new after an update", () => {
  it("the newest entry is the release in package.json, and every line has words in both languages", () => {
    expect(RELEASES[0].version).toBe(JSON.parse(readFileSync("package.json", "utf8")).version);
    expect(RELEASE).toBe(RELEASES[0].version);
    for (const r of RELEASES) {
      expect(r.items.length).toBeGreaterThanOrEqual(3); expect(r.items.length).toBeLessThanOrEqual(7);
      for (const x of r.items) if (x.pic) for (const l of ["he", "en"]) for (const t of ["light", "dark"]) expect(existsSync(`public/whats-new/${x.id}-${l}-${t}.webp`), `${x.id} ${l} ${t}`).toBe(true);
      for (const x of r.items) if (x.clip) { expect(x.pic, "a clip lies over its picture").toBe(true); for (const l of ["he", "en"]) for (const t of ["light", "dark"]) { const f = `public/whats-new/${x.id}-${l}-${t}.mp4`; expect(existsSync(f), f).toBe(true); expect(statSync(f).size, f).toBeLessThan(350 * 1024); expect(readFileSync(f).subarray(0, 64).includes("ftyp") && readFileSync(f).indexOf("moov") < readFileSync(f).indexOf("mdat"), `${f} starts before it is all there`).toBe(true); } }
      for (const d of [he, en]) for (const x of r.items) { const w = (d.whatsNew as unknown as Record<string, Record<string, { title: string; body: string }>>)[r.id][x.id]; expect(w.title && w.body).toBeTruthy(); }
    }
  });
  it("compares release numbers as numbers", () => { expect(newer("2.10.0", "2.9.1")).toBe(true); expect(newer("2.0.0", "2.0.0")).toBe(false); expect(newer("1.9.0", "2.0.0")).toBe(false); });
  it("someone who already used Havruta hears once, a new person does not", async () => {
    exists.mockResolvedValue(true);
    expect(await unseenSince()).toBe("0"); expect(releasesSince("0")).toHaveLength(1);
    markSeen(); expect(await unseenSince()).toBeNull();
    store.clear(); exists.mockResolvedValue(false);
    expect(await unseenSince()).toBeNull(); expect([...store.values()]).toEqual([RELEASE]);
    exists.mockResolvedValue(true); expect(await unseenSince(), "after choosing a code").toBeNull();
  });
  it("someone from the last published release gets one short list", () => { const l = releasesSince("2.0.0"); expect(l).toHaveLength(1); expect(l[0].items.length).toBeLessThanOrEqual(6); });
  it("the demo neither shows nor remembers anything", async () => { demo.mockReturnValue(true); exists.mockResolvedValue(true); expect(await unseenSince()).toBeNull(); expect(store.size).toBe(0); });
  it("an older number shows the releases in between", async () => { store.set("havruta.seenVersion", "1.0.0"); expect(await unseenSince()).toBe("1.0.0"); expect(releasesSince("1.0.0").length).toBeGreaterThan(0); });
});
