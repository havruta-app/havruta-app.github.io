// The course's number from the open course list, links that heal themselves, encrypted files through the extension, Moodle address check.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, type Event } from "nostr-tools";
import { looksClean, matchCode, resolveCode } from "../src/courses/codeMatch";
import { db, getKV, setKV, type Course } from "../src/db/db";
import { setCourseCode } from "../src/moodle/sync";
import { courseKey } from "../src/crypto/hash";
// @ts-expect-error plain JS
import { checkInstitutions, checkMoodle } from "../tools/campus-sync/institutions.mjs";

let catalog = [{ code: "03681105", name: "מבוא מורחב למדעי המחשב", groups: [] }, { code: "03682157", name: "תוכנה 1", groups: [] }];
vi.mock("../src/campus/catalog", () => ({ hasCatalog: () => true, campusCatalog: async () => ({ list: catalog }) }));
let relays: Record<string, { has: boolean; down?: boolean; got: Event[] }> = {};
vi.mock("../src/social/nostr", async (orig) => ({ ...(await orig<object>()), getPool: () => ({
  subscribeMany: ([u]: string[], _f: unknown, h: { onevent(): void; oneose(): void; onclose(): void }) => {
    setTimeout(() => { const r = relays[u]; if (r.down) return h.onclose(); if (r.has) h.onevent(); h.oneose(); }, 1);
    return { close() {} };
  },
  publish: ([u]: string[], ev: Event) => [Promise.resolve(void relays[u].got.push(ev))],
}) }));

const T = [{ code: "01040012", name: "חשבון דיפרנציאלי ואינטגרלי 1ת" }, { code: "02340218", name: "מבני נתונים 1" }, { code: "02340219", name: "מבני נתונים 2" }];
const c = (shortname: string, fullname: string) => ({ shortname, fullname });

describe("matchCode", () => {
  it("knows other ways of writing the same number", () => {
    expect(matchCode(c("104012", "חשבון דיפרנציאלי ואינטגרלי 1ת - חורף"), T)).toMatchObject({ code: "01040012", sure: true });
    expect(matchCode(c("0368-1105-01", "מבוא מורחב למדעי המחשב"), catalog)).toMatchObject({ code: "03681105", sure: true });
    expect(matchCode(c("0368-1105-07", "מבוא מורחב למדעי המחשב"), catalog)?.code).toBe("03681105"); // another group, the same course
  });
  it("only suggests when the name disagrees or is all there is", () => {
    expect(matchCode(c("02340218", "Sandbox"), T)).toMatchObject({ sure: false });
    expect(matchCode(c("DS", "מבני נתונים 1"), T)).toMatchObject({ code: "02340218", sure: false });
  });
  it("stays quiet when nothing is clear", () => {
    expect(matchCode(c("DS", "מבני נתונים"), T)).toBeNull();
    expect(matchCode(c("234218-234219", "מבני נתונים"), T)).toBeNull(); // two courses in one
    expect(matchCode(c("2026", "כללי 2026"), T)).toBeNull();
  });
  it("skips courses already written as in the list", () => {
    expect([looksClean("technion", "02340218"), looksClean("technion", "234218"), looksClean("bgu", "202 1 1011"), looksClean("braude", "61767")]).toEqual([true, false, true, true]);
  });
});

describe("resolveCode", () => {
  const id = "a:1", get = () => db.courses.get(id);
  beforeEach(async () => {
    await Promise.all([db.courses.clear(), db.accounts.clear(), db.kv.clear()]);
    await db.accounts.put({ id: "a", institutionId: "il-tau", siteUrl: "https://moodle.tau.ac.il/2026" } as never);
    await db.courses.put({ id, accountId: "a", moodleId: 1, shortname: "0368-1105-01", fullname: "מבוא מורחב למדעי המחשב", courseHash: "h", courseCode: "0368 1105 01", courseKey: await courseKey("il-tau", "0368 1105 01") } as Course);
  });
  it("moves the course to its real number and keeps listening to the old one", async () => {
    const old = (await get())!.courseKey;
    await resolveCode((await get())!);
    expect(await get()).toMatchObject({ courseCode: "03681105", courseKey: await courseKey("il-tau", "03681105"), altKey: old });
  });
  it("never replaces what the student typed", async () => {
    await setCourseCode(id, "my code");
    await resolveCode((await get())!);
    const now = (await get())!;
    expect(now.courseCode).toBe("my code");
    expect(now.altKey).toBeUndefined();
  });
  it("asks when unsure, and doesn't ask again after a no", async () => {
    await db.courses.update(id, { shortname: "soft", fullname: "תוכנה 1", courseCode: "soft" });
    await resolveCode((await get())!);
    expect((await get())!.courseCode).toBe("soft");
    expect(await getKV(`course.codeHint.${id}`, null)).toMatchObject({ code: "03682157" });
    await setKV(`course.codeHint.${id}`, null); await setKV(`course.codeNo.${id}`, "03682157");
    await resolveCode((await get())!, Date.now() + 40 * 86400_000);
    expect(await getKV(`course.codeHint.${id}`, null)).toBeNull();
  });
});

describe("links heal themselves", () => {
  it("puts the event back only where it is missing, unchanged", async () => {
    const { heal } = await import("../src/share/relay");
    const ev = finalizeEvent({ kind: 30078, created_at: 1, tags: [], content: "x" }, generateSecretKey());
    relays = { a: { has: true, got: [] }, b: { has: false, got: [] }, c: { has: false, down: true, got: [] } };
    expect(await heal(ev, ["a", "b", "c"])).toEqual(["b"]);
    expect([relays.a.got.length, relays.c.got.length]).toEqual([0, 0]);
    expect(relays.b.got[0]).toBe(ev);
  });
});

describe("the extension's cloud address", () => {
  it("allows one exact Google Drive address and nothing else", async () => {
    const src = (await import("node:fs")).readFileSync("extension/background.js", "utf8");
    const re = new RegExp(/&& \/(\^https:.*drive.*\$)\/\.test\(url\);/.exec(src)![1]);
    const ok = "https://drive.usercontent.google.com/download?id=ID1234567890&export=download";
    expect(re.test(ok)).toBe(true);
    for (const bad of [ok.replace("https", "http"), ok.replace(".com/", ".com.evil.example/"), ok + "&confirm=t", ok.replace("download?", "other?"), "https://mail.google.com/"]) expect(re.test(bad)).toBe(false);
  });
});

describe("Moodle address check", () => {
  const answer = (x: unknown, status = 200) => async () => new Response(typeof x === "string" ? x : JSON.stringify(x), { status });
  const state = async (f: unknown) => (await checkMoodle("https://m.example", f)).state;
  it("tells apart app key, browser only, gone and unclear", async () => {
    expect(await state(answer([{ data: { enablewebservices: 1, enablemobilewebservice: 1 } }]))).toBe("app");
    expect(await state(answer([{ data: { enablewebservices: 1, enablemobilewebservice: 0 } }]))).toBe("browser");
    expect(await state(answer("no", 404))).toBe("broken");
    expect(await state(answer("no", 403))).toBe("unclear");
    expect(await state(answer("<html>captcha</html>"))).toBe("unclear");
    expect(await state(async () => { throw Object.assign(new Error("x"), { cause: { code: "ENOTFOUND" } }); })).toBe("broken");
    expect(await state(async () => { throw new DOMException("slow", "TimeoutError"); })).toBe("unclear");
  });
  it("covers every institution, and an unclear answer is no problem", async () => {
    const { INSTITUTIONS } = await import("../src/moodle/institutions");
    const r = await checkInstitutions({ fetch: answer("no", 403) });
    expect(r.problems).toEqual([]);
    expect(r.unclear).toHaveLength(INSTITUTIONS.filter((i) => i.baseUrl).length);
    expect(r.table).not.toContain("{yy");
    // Everything gone at once means the checking server has no network, not that the universities vanished.
    const gone = async () => { throw Object.assign(new Error("x"), { cause: { code: "ENOTFOUND" } }); };
    expect((await checkInstitutions({ fetch: gone })).problems).toEqual([]);
  });
});
