// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { cloudErrorKind } from "../src/cloud/errors";
import type * as Drive from "../src/cloud/gdrive";
import { vault } from "../src/crypto/vault";
import { db, getKV, isDeviceLocalKey, setKV } from "../src/db/db";
import { describe as say, setMeta } from "../src/sync/device";

const FILES = "https://www.googleapis.com/auth/drive.file", CAL = "https://www.googleapis.com/auth/calendar.app.created";
type Reply = { access_token?: string; expires_in?: number; scope?: string; error?: string };
let asked: { prompt?: string; login_hint?: string }[], replies: Reply[], email: string, bad: Set<string>, sent: string[], n: number, now: number, active: boolean | undefined, /** A window uses up the click, as in a real browser. */ spent = false;
/** The page opened again: nothing in memory, and the vault locked until the code is typed. */
async function reload(o: { newBrowser?: boolean } = {}): Promise<typeof Drive> { if (o.newBrowser) sessionStorage.clear(); vi.resetModules(); const v = (await import("../src/crypto/vault")).vault, g = await import("../src/cloud/gdrive"); await v.unlock("123456"); return g; }
const later = () => vi.waitFor(async () => expect(await getKV("cloud.gdrive.access", null)).not.toBeNull());
let g: typeof Drive;
beforeEach(async () => {
  asked = []; replies = []; email = "noa@example.com"; bad = new Set(); sent = []; n = 0; now = 1.8e12; active = undefined; spent = false; sessionStorage.clear(); localStorage.clear();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.stubGlobal("fetch", async (u: string, o?: RequestInit) => {
    const token = new Headers(o?.headers).get("authorization")!.slice(7); sent.push(token); if (bad.has(token)) return new Response("{}", { status: 401 });
    return new Response(JSON.stringify(u.includes("/about") ? { user: { emailAddress: email } } : { files: [] }));
  });
  Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => (active === undefined ? undefined : { isActive: active }) });
  (window as unknown as { google: unknown }).google = { accounts: { oauth2: { revoke: vi.fn(), initTokenClient: (c: { callback: (r: Reply) => void }) => ({ requestAccessToken: (r: object) => { asked.push(r); if (spent) active = false; const x = replies.shift() ?? {}; setTimeout(() => c.callback(x.error ? x : { access_token: `t${++n}`, expires_in: 3600, scope: FILES, ...x })); } }) } } };
  await Promise.all(db.tables.map((t) => t.clear())); vault.lock(); await vault.create("123456"); await setKV("settings.googleClientId", "id"); g = await reload(); await g.gdrive.connect(); asked = []; sent = [];
}, 20_000);
afterEach(() => vi.restoreAllMocks());

it("after a reload, or the browser closed, the same access goes on with no window", async () => {
  await later(); const raw = JSON.stringify(await db.kv.get("cloud.gdrive.access")); expect(raw).not.toContain("t1"); expect(raw).not.toContain("noa@"); expect(isDeviceLocalKey("cloud.gdrive.access")).toBe(true);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("t1");
  g = await reload({ newBrowser: true }); now += 50 * 60_000;
  expect(await g.gdrive.silentReady()).toBe(true); await g.gdrive.renew!(); await g.api("https://x/files"); expect(asked).toEqual([]); expect(sent).toEqual(["t1"]);
});
it("locked, it can't be used; opened with the code, it can", async () => {
  const v = (await import("../src/crypto/vault")).vault; v.lock(); expect(await g.gdrive.silentReady()).toBe(false); await expect(g.api("https://x/")).rejects.toThrow("GOOGLE_EXPIRED"); expect(sent).toEqual([]);
  await v.unlock("123456"); expect(await g.gdrive.silentReady()).toBe(true);
});
it("signed in on the lock screen, before there is a code: kept once there is one", async () => {
  await db.kv.clear(); await setKV("settings.googleClientId", "id"); vi.resetModules(); g = await import("../src/cloud/gdrive"); const v = (await import("../src/crypto/vault")).vault;
  await g.gdrive.connect(); expect(await getKV("cloud.gdrive.access", null)).toBeNull(); expect(await g.gdrive.silentReady()).toBe(true); await v.create("123456"); await later(); expect(await g.gdrive.silentReady()).toBe(true);
});
it("over, or about to be: by itself nothing opens, and a click renews the same account with nothing to choose", async () => {
  now += 3600_000 - 60_000; expect(await g.gdrive.silentReady()).toBe(false); // the last 90 seconds are not used
  await expect(g.api("https://x/")).rejects.toThrow("GOOGLE_EXPIRED"); active = false; await expect(g.gdrive.renew!()).rejects.toThrow("GOOGLE_EXPIRED"); expect(asked).toEqual([]); expect(cloudErrorKind(new Error("GOOGLE_EXPIRED"))).toBe("renew");
  active = true; await g.gdrive.renew!(); expect(asked).toEqual([{ prompt: "", login_hint: "noa@example.com" }]);
  g = await reload(); await g.api("https://x/"); expect(sent.at(-1)).toBe("t2"); expect(asked).toHaveLength(1);
});
it.each([["interaction_required", "select_account"], ["consent_required", "consent"], ["login_required", "select_account"]])("Google answers %s: the full window, now or at the next click", async (error, prompt) => {
  now += 3600_000; replies = [{ error }]; await g.gdrive.renew!(); expect(asked.map((a) => a.prompt)).toEqual(["", prompt]);
  now += 3600_000; asked = []; replies = [{ error }]; active = true; spent = true; const p = g.gdrive.renew!(); await expect(p).rejects.toThrow("GOOGLE_EXPIRED"); // a second window would be blocked
  active = true; spent = false; await g.gdrive.renew!(); expect(asked.map((a) => a.prompt)).toEqual(["", prompt]); now += 3600_000; await g.gdrive.renew!(); expect(asked.at(-1)!.prompt).toBe("");
});
it("asked for by several at once: one window", async () => {
  now += 3600_000; await Promise.all([g.gdrive.renew!(), g.gdrive.renew!(), g.googleAccess()]); await g.gdrive.renew!(); expect(asked).toHaveLength(1);
});
it("another account picked in the window: nothing goes to its Drive", async () => {
  now += 3600_000; email = "other@example.com"; await expect(g.gdrive.renew!()).rejects.toThrow("OTHER_ACCOUNT"); expect(await g.gdrive.silentReady()).toBe(false); expect(await g.gdrive.connected()).toBe("noa@example.com");
  email = "noa@example.com"; await g.gdrive.renew!(); expect(asked.at(-1)!.prompt).toBe("select_account"); expect(await g.gdrive.silentReady()).toBe(true);
});
it("the calendar was not allowed: asked for, and then both work without a window", async () => {
  replies = [{ scope: `${FILES} ${CAL}` }]; await g.googleAccess(`${FILES} ${CAL}`); await g.googleAccess(`${FILES} ${CAL}`); await g.gdrive.renew!(); expect(asked).toHaveLength(1);
  now += 3600_000; replies = [{ scope: CAL }]; await expect(g.gdrive.renew!()).rejects.toThrow("NO_SHARE"); expect(await g.gdrive.silentReady()).toBe(false);
});
it("gone when Google refuses it, when it is disconnected, and when the device is left or removed", async () => {
  await later(); bad.add("t1"); await expect(g.api("https://x/")).rejects.toThrow("GOOGLE_EXPIRED"); expect(await getKV("cloud.gdrive.access", null)).toBeNull(); expect(await g.gdrive.silentReady()).toBe(false);
  for (const leave of ["disconnect", "forget"] as const) { await g.gdrive.connect(); await later(); await g.gdrive[leave]!(); expect(await getKV("cloud.gdrive.access", null)).toBeNull(); expect(await g.gdrive.silentReady()).toBe(false); expect(await g.gdrive.connected()).toBeNull(); }
});
it("a shared computer: only in this tab, sealed, and gone with the lock or the browser", async () => {
  await later(); await say({ officeMode: true }); expect(await getKV("cloud.gdrive.access", null)).toBeNull();
  now += 3600_000; await g.gdrive.renew!(); const kept = sessionStorage.getItem("cloud.gdrive.access")!; expect(kept).toBeTruthy(); expect(kept).not.toContain("t2"); expect(await getKV("cloud.gdrive.access", null)).toBeNull();
  g = await reload(); expect(await g.gdrive.silentReady()).toBe(true); // the same tab, after its code
  g = await reload({ newBrowser: true }); expect(await g.gdrive.silentReady()).toBe(false);
  await g.gdrive.renew!(); expect(sessionStorage.getItem("cloud.gdrive.access")).toBeTruthy(); (await import("../src/crypto/vault")).vault.lock(); expect(sessionStorage.getItem("cloud.gdrive.access")).toBeNull();
  await (await import("../src/crypto/vault")).vault.unlock("123456"); expect(await g.gdrive.silentReady()).toBe(false);
});
it("a sync that was asked for renews first; one that wasn't only says it is paused", async () => {
  vi.resetModules(); const c = await import("../src/cloud"), { gdrive } = await import("../src/cloud/gdrive"), v = (await import("../src/crypto/vault")).vault; await v.unlock("123456"); await setKV("cloud.active", "gdrive"); await setMeta("deviceId", "a"); now += 3600_000;
  const run = await import("../src/sync/run"); active = false; await run.flush(); run.start(); await run.flush(); expect(asked).toEqual([]); await vi.waitFor(async () => expect((await db.syncMeta.get("status"))?.value).toMatchObject({ state: "paused" })); run.halt();
  active = true; const p = { ...gdrive, store: undefined, read: async () => null, write: async () => {} }; await c.syncNow(p); expect(asked).toEqual([{ prompt: "", login_hint: "noa@example.com" }]);
});
