import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db, getKV, setKV } from "../src/db/db";
import { CAL_KEY, syncToGoogle } from "../src/calendar/gcal";
import { collectExtras, PREF_KEYS } from "../src/moodle/pairing";
import { exportSnapshot } from "../src/db/snapshot";

const made: string[] = [];
beforeEach(async () => {
  await db.kv.clear(); made.length = 0;
  vi.stubGlobal("location", { origin: "https://havruta-app.github.io", pathname: "/" });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && /\/calendars$/.test(String(url))) { made.push("cal"); return new Response(JSON.stringify({ id: "new@group" }), { status: 200 }); }
    return new Response("{}", { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

it("a device that got the calendar's id fills the same calendar", async () => {
  await setKV(CAL_KEY, "first@group");
  const told = vi.fn(async () => {});
  await syncToGoogle("t", { deadlinePrefix: "", onCreated: told });
  expect(made).toEqual([]); expect(told).not.toHaveBeenCalled();
});
it("a new calendar is told to the other devices at once, and a failure there does not stop it", async () => {
  const seen: string[] = [];
  await syncToGoogle("t", { deadlinePrefix: "", onCreated: async () => { seen.push(await getKV(CAL_KEY, "")); throw new Error("offline"); } });
  expect(made).toEqual(["cal"]); expect(seen).toEqual(["new@group"]);
});
it("the id travels by QR and in the backup", async () => {
  await setKV(CAL_KEY, "first@group");
  expect(PREF_KEYS).toContain(CAL_KEY);
  vi.stubGlobal("localStorage", { getItem: () => null });
  expect((await collectExtras({ prefs: true, groups: false, keys: false })).prefs!.kv[CAL_KEY]).toBe("first@group");
  expect((await exportSnapshot()).kv.find((r) => r.key === CAL_KEY)?.value).toBe("first@group");
});
