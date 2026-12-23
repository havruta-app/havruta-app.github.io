import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain JS module of the extension
import { cleanReminders, createReminders, takeDue } from "../extension/reminders.js";
import { reminderList } from "../src/reminders/viaExtension";
import { db } from "../src/db/db";
import { exportSnapshot, importSnapshot } from "../src/db/snapshot";
import { vault } from "../src/crypto/vault";

const H = 3600_000;
const rem = (id: string, at: number, due = at + 5 * H) => ({ id, at, due, title: id, body: "b", route: "#/course/x" });

describe("reminders through the extension", () => {
  it("keeps only what it should, with a safe route", () => {
    expect(cleanReminders([rem("a", 1), { id: "x" }, null, { ...rem("b", 2), route: "https://evil.example", extra: 1 }])).toEqual([rem("a", 1), { ...rem("b", 2), route: "#/" }]);
    expect(cleanReminders("no")).toEqual([]);
  });
  it("shows the latest one for each task, and drops tasks whose time has passed", () => {
    const { show, later } = takeDue([rem("a", 10, 100), rem("a", 20, 100), rem("old", 5, 30), rem("b", 200, 300)], 50);
    expect(show.map((r: { id: string; at: number }) => [r.id, r.at])).toEqual([["a", 20]]); expect(later).toHaveLength(1);
  });
  it("arms the next one, shows it, opens the right screen, and erases everything when turned off", async () => {
    let now = 1000, badge = ""; const store: Record<string, unknown> = {}, log: string[] = []; let alarm: number | null = null;
    const chrome = {
      storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: object) => void Object.assign(store, structuredClone(o)), remove: async (k: string) => void delete store[k] } },
      permissions: { contains: async () => true }, action: { setBadgeText: async (o: { text: string }) => { badge = o.text; } }, alarms: { create: async (_: string, o: { when: number }) => { alarm = o.when; }, clear: async () => { alarm = null; } },
      runtime: { getURL: (x: string) => x }, notifications: { create: async (id: string) => log.push(id), clear: () => {} },
      tabs: { query: async () => [], create: async (o: { url: string }) => log.push(o.url) },
    };
    const r = createReminders({ chrome, now: () => now });
    await r.from("https://h.example/"); await r.set([rem("a", 9000, 50_000), rem("b", 20_000, 50_000)], [{ due: 50_000, title: "a", body: "", route: "#/" }]); expect(badge).toBe("1"); expect(alarm).toBe(9000);
    now = 9001; await r.fire(); expect(log).toEqual(["#/course/x\na"]); expect(alarm).toBe(20_000);
    await r.clicked(log[0]); expect(log[1]).toBe("https://h.example/#/course/x");
    await r.off(); expect(store).toEqual({ appBase: "https://h.example/" }); expect(alarm).toBeNull(); expect(badge).toBe("");
  });
  it("Havruta hands over only what is still ahead", () => {
    const list = reminderList([{ id: "a", courseId: "c", courseName: "C", name: "N", due: 100 * 3600, kind: "assign", url: "#/x" }], [72, 24, 6], (k, o) => `${k}|${o?.name ?? o?.when}`, (s) => `${s / 3600}h`, 50 * H);
    expect(list.map((r) => [r.at / H, r.body])).toEqual([[76, "remind.body|24h"], [94, "remind.body|6h"]]);
  });
});

describe("a Moodle only the computer can read", () => {
  beforeEach(async () => { await db.delete(); await db.open(); });
  it("its deadlines and announcements reach the phone, and a newer copy replaces them", async () => {
    await vault.create("test-pin-1");
    const el = { dataset: { havrutaExtension: "0.9.0" } as Record<string, string> }; vi.stubGlobal("document", { documentElement: el });
    const acc = { id: "il-haifa:7", institutionId: "il-haifa", userId: 7, fullname: "", siteUrl: "https://m.example", tokenRef: "", authMode: "extension-session" as const, status: "ok" as const, createdAt: 1, lastSyncOk: 100 };
    const dl = (n: number) => ({ id: `il-haifa:7:event:${n}`, courseId: "il-haifa:7:1", name: `d${n}`, due: n });
    await db.accounts.put(acc); await db.deadlines.bulkPut([dl(1), dl(2)]);
    const one = await exportSnapshot();
    expect(JSON.stringify({ ...one, sealedGrades: undefined })).not.toContain(":event:1");
    await db.deadlines.delete(dl(1).id); await db.accounts.update(acc.id, { lastSyncOk: 200 }); const two = await exportSnapshot();
    const names = async () => (await db.deadlines.toArray()).map((d) => d.name);
    delete el.dataset.havrutaExtension; await db.deadlines.clear();
    await importSnapshot(one); expect(await names()).toEqual(["d1", "d2"]);
    await importSnapshot(two); expect(await names()).toEqual(["d2"]);
    await importSnapshot(one); expect(await names()).toEqual(["d2"]);
    el.dataset.havrutaExtension = "0.9.0"; await db.deadlines.clear(); await importSnapshot(two); expect(await names()).toEqual([]);
  });
});
