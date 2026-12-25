process.env.TZ = "Asia/Jerusalem";
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKV, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { calendarState, patient, syncToGoogle } from "../src/calendar/gcal";
import { adoptToken, gdrive } from "../src/cloud/gdrive";
import { BACKUP, syncNow } from "../src/cloud";
import { cloudErrorKind } from "../src/cloud/errors";
import type { CloudProvider } from "../src/cloud/types";
import { MoodleClient } from "../src/moodle/client";
import { daysOn } from "../src/components/Briefing";

const answer = (status: number, body: unknown = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status });
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); vi.stubGlobal("location", { origin: "https://x", pathname: "/", hash: "" }); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Google Calendar in trouble", () => {
  const exam = { id: "p", title: "x", due: Math.floor(Date.now() / 1000) + 86400, checklist: [], status: "todo", updatedAt: 1, kind: "exam" } as never;
  const fast = () => { const real = setTimeout; vi.stubGlobal("setTimeout", (f: () => void, ms?: number) => real(f, Math.min(ms ?? 0, 1))); };
  it("a site hiccup never makes a second calendar; a deleted one is made again", async () => {
    fast(); await setKV("gcal.calendarId", "cal1");
    let status = 503; const made: string[] = [];
    vi.stubGlobal("fetch", async (u: string, i: RequestInit = {}) => { if (i.method === "POST" && u.endsWith("/calendars")) { made.push(u); return answer(200, { id: "cal2" }); } return answer(status); });
    await expect(syncToGoogle("t", { deadlinePrefix: "" })).rejects.toThrow("GCAL_503");
    expect(made).toHaveLength(0);
    status = 404;
    await syncToGoogle("t", { deadlinePrefix: "" });
    expect(made).toHaveLength(1);
    expect(await getKV("gcal.calendarId", "")).toBe("cal2");
  });
  it("what was not written is not marked as sent, and is reported", async () => {
    fast(); await setKV("gcal.calendarId", "cal1"); await setKV("gcal.eventIds", ["old1"]);
    await db.plannerItems.bulkPut([exam, { ...(exam as object), id: "q" } as never]);
    let first = "";
    vi.stubGlobal("fetch", async (u: string, i: RequestInit = {}) => {
      if (i.method === "DELETE") return answer(500);
      const id = /\/events\/(\w+)/.exec(u)?.[1];
      if (!id) return answer(200, { id: "cal1" });
      first ||= id;
      return answer(id === first ? 503 : 200);
    });
    expect(await syncToGoogle("t", { deadlinePrefix: "" })).toEqual({ written: 1, removed: 0, failed: 1 });
    expect((await calendarState()).changed).toBe(1);
    expect(await getKV<string[]>("gcal.eventIds", [])).toContain("old1"); // still there: removed next time
  });
  it("slowing down is waited for, a missing permission is not", async () => {
    let n = 0;
    expect((await patient(async () => answer(++n < 3 ? 429 : 200), 1)).status).toBe(200);
    n = 0;
    expect((await patient(async () => { n++; return answer(403, { error: { errors: [{ reason: "insufficientPermissions" }] } }); }, 1)).status).toBe(403);
    expect(n).toBe(1);
  });
});

describe("Google Drive in trouble", () => {
  const drive = (o: { list?: number; folder?: "ok" | "trashed" | "gone" }) => {
    const made: string[] = [];
    vi.stubGlobal("fetch", async (u: string, i: RequestInit = {}) => {
      if (u.includes("/about")) return answer(200, { user: { emailAddress: "a@b" } });
      if (i.method === "POST" && u.includes("/files?fields=id")) { made.push(String(i.body)); return answer(200, { id: `new${made.length}` }); }
      if (u.includes("fields=trashed")) return o.folder === "gone" ? answer(404) : answer(200, { trashed: o.folder === "trashed" });
      if (u.includes("mimeType")) return answer(o.list ?? 200, { files: [] });
      return answer(200, { files: [] });
    });
    return made;
  };
  const inTo = () => adoptToken({ token: "t", exp: Date.now() + 3600_000 });
  it("does not make a second folder when the search failed", async () => {
    const made = drive({ list: 503 }); await inTo();
    await expect(gdrive.read(BACKUP)).rejects.toThrow("503");
    expect(made).toHaveLength(0);
  });
  it("two reads at once make one folder", async () => {
    const made = drive({}); await inTo();
    await Promise.all([gdrive.read("a"), gdrive.read("b")]);
    expect(made).toHaveLength(1);
  });
  it("a folder the student deleted is made again, one that is there is kept", async () => {
    for (const [folder, n] of [["trashed", 1], ["gone", 1], ["ok", 0]] as const) {
      const made = drive({ folder }); await inTo(); await setKV("cloud.gdrive.folder.root.Havruta", `old-${folder}`);
      await gdrive.read(BACKUP);
      expect(made, folder).toHaveLength(n);
    }
  });
});

describe("a damaged backup in the cloud", () => {
  const cloud = (bad: () => unknown) => {
    const written: string[] = [];
    const p = { id: "folder", name: "M", available: async () => true, connected: async () => "m", connect: async () => "m", disconnect: async () => {}, silentReady: async () => true,
      read: async (n: string) => (n === BACKUP && !written.length ? { data: bad(), etag: "1" } : null), write: async (n: string) => { written.push(n); }, saveText: async () => {} } as unknown as CloudProvider;
    return { p, written };
  };
  it("is left alone the first time, and replaced when still damaged at a later sync", async () => {
    await vault.create("123456"); const t = vi.spyOn(Date, "now"), at = Date.now(); t.mockReturnValue(at);
    for (const bad of [() => JSON.parse("{\"v\":1,"), () => ({ v: 1, hello: 1 })]) {
      await db.kv.delete("cloud.damagedAt"); const { p, written } = cloud(bad); t.mockReturnValue(at);
      const e = await syncNow(p).catch((x) => x);
      expect(cloudErrorKind(e)).toBe("corrupt");
      await syncNow(p).catch(() => {});
      expect(written).toEqual([]);
      t.mockReturnValue(at + 61_000);
      await syncNow(p);
      expect(written).toContain(BACKUP);
    }
  });
  it("a backup of a newer version is never replaced", async () => {
    await vault.create("123456");
    const { p, written } = cloud(() => ({ v: 1, schema: 999, accounts: [], courses: [], sections: [], assignments: [], posts: [], groups: [], kv: [] }));
    for (let i = 0; i < 2; i++) expect(cloudErrorKind(await syncNow(p).catch((x) => x))).toBe("newer");
    expect(written).toEqual([]);
  });
});

describe("time", () => {
  it("a Moodle site that never answers ends as a connection problem", async () => {
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException("t", "TimeoutError")), 5); return c.signal; });
    const fetchImpl = ((_u: string, i: RequestInit) => new Promise((_ok, no) => i.signal!.addEventListener("abort", () => no(i.signal!.reason)))) as typeof fetch;
    await expect(new MoodleClient({ siteUrl: "https://m", token: "t", fetchImpl }).siteInfo()).rejects.toMatchObject({ code: "cors" });
    expect(spy).toHaveBeenCalled();
  });
  it("tomorrow is tomorrow when the clock changes", () => {
    for (const [y, m, d] of [[2027, 9, 31], [2027, 2, 26], [2026, 11, 31]]) {
      const day = new Date(y, m, d), next = daysOn(day, 1);
      expect(next.getDate()).toBe(new Date(y, m, d + 1).getDate());
      expect(next.getHours()).toBe(0);
    }
  });
});
