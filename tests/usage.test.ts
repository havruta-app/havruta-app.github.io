import { beforeEach, describe, expect, it } from "vitest";
import { _setSenderForTests, screenOf, setUsageOn, track, trackScreen, trackSetup } from "../src/usage";
import { summarise } from "../src/social/communityStats";

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
(globalThis as any).sessionStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
let sent: string[] = [];
beforeEach(() => { store.clear(); sent = []; _setSenderForTests((u) => sent.push(u)); });
const paths = () => sent.map((u) => new URL(u).searchParams.get("p"));

describe("anonymous usage counts", () => {
  it("sends nothing without a configured site", () => {
    expect(track("post")).toBe(false);
    expect(sent).toEqual([]);
  });
  it("sends only fixed names, and drops anything that could identify", () => {
    track("connect-ok", "il-technion", "site"); track("connect-ok", "moodle.example.ac.il/user 5", "site"); track("ai-ask", "Dor Gilad", "site");
    expect(paths()).toEqual(["do/connect-ok/il-technion", "do/connect-ok", "do/ai-ask"]);
    expect(sent[0].startsWith("https://site.goatcounter.com/count?")).toBe(true);
  });
  it("early connection steps carry the institution and a short reason only", () => {
    track("connect-pick", "il-tau", "site"); track("connect-login", "il-tau-link", "site"); track("connect-stuck", "il-tau-paste-pageurl", "site");
    track("connect-stuck", "il-tau-https://moodle.tau.ac.il/?token=abc", "site");
    expect(paths()).toEqual(["do/connect-pick/il-tau", "do/connect-login/il-tau-link", "do/connect-stuck/il-tau-paste-pageurl", "do/connect-stuck"]);
  });
  it("screens carry no ids and count once per 10 minutes", () => {
    expect(screenOf(["course", "acc:123"])).toBe("course");
    expect(screenOf(["groups", "secret"])).toBe("groups");
    expect(screenOf([""])).toBe("dashboard");
    expect(screenOf(["weird"])).toBe("other");
    expect(trackScreen("calendar", "site", 1_000_000)).toBe(true);
    expect(trackScreen("calendar", "site", 1_000_000 + 60_000)).toBe(false);
    expect(trackScreen("calendar", "site", 1_000_000 + 11 * 60_000)).toBe(true);
  });
  it("respects the off switch and the owner's device", () => {
    setUsageOn(false); expect(track("post", undefined, "site")).toBe(false);
    setUsageOn(true); store.set("havruta.noCount", "1"); expect(track("post", undefined, "site")).toBe(false);
    expect(sent).toEqual([]);
  });
  it("reports the setup once a day", () => {
    expect(trackSetup(["inst/il-technion", "lang/he", "bad item!"], "site", "2026-12-21")).toBe(2);
    expect(trackSetup(["inst/il-technion"], "site", "2026-12-21")).toBe(0);
    expect(trackSetup(["inst/il-technion"], "site", "2026-12-22")).toBe(1);
  });
});

describe("community numbers", () => {
  const ev = (id: string, kind: number, pubkey: string, tags: string[][], at = 1_800_000_000) => ({ id, kind, pubkey, tags, created_at: at, content: "", sig: "" });
  it("counts people, posts, group messages, likes, open groups and links", () => {
    const now = 1_800_000_000 * 1000 + 1000;
    const s = summarise([
      ev("1", 1, "a", [["t", "havruta-v1"], ["r", "c1"]]), ev("2", 1, "b", [["t", "havruta-v1"], ["r", "c2"]]), ev("2", 1, "b", [["t", "havruta-v1"], ["r", "c2"]]),
      ev("3", 1, "a", [["t", "havruta-v1"], ["g", "grp"]]), ev("4", 7, "c", [["t", "havruta-v1"]]),
      ev("5", 30078, "a", [["k", "open-group"], ["d", "g1"]]), ev("6", 30078, "a", [["k", "open-group"], ["d", "g1"]]),
      ev("7", 30078, "z", [["t", "havruta-share-v1"]]), ev("8", 1, "old", [["t", "havruta-v1"]], 1_000_000_000),
    ] as never, 30, now);
    expect(s).toMatchObject({ authors: 3, posts: 2, groupMessages: 1, reactions: 1, openGroups: 1, sharedLinks: 1, courses: 2 });
    expect(s.daily).toHaveLength(1);
  });
});
