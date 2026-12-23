/**
 * Full Moodle sync against a fake site that misbehaves like real ones do: a token revoked midway,
 * forums blocked in one course, grade rows with "-" and missing values. Local data must never be wiped.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/crypto/vault", () => ({ vault: { get: async () => "tok", set: async () => {}, del: async () => {} } }));
import { db, type Account } from "../src/db/db";
import { readMissingContents, syncAccount } from "../src/moodle/sync";
import { AuthExpiredError } from "../src/moodle/client";

const store = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, String(v)), removeItem: (k: string) => store.delete(k) };
vi.spyOn(console, "warn").mockImplementation(() => {});

const account = { id: "acc", institutionId: "il-technion", siteUrl: "https://moodle.example", userId: 7, fullname: "S", tokenRef: "tok.acc", createdAt: 1 } as unknown as Account;
const START = Math.floor(new Date("2026-10-25").getTime() / 1000);
const COURSES = [
  { id: 1, shortname: "02340218", fullname: "מבני נתונים 1", startdate: START },
  { id: 2, shortname: "00440131", fullname: "אותות ומערכות", startdate: START },
];

type Handler = (fn: string, body: URLSearchParams) => unknown;
const ex = (errorcode: string, message = errorcode) => ({ exception: "moodle_exception", errorcode, message });
function fakeMoodle(h: Handler) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: URLSearchParams }) => {
    const fn = init.body.get("wsfunction")!;
    calls.push(fn);
    const out = h(fn, init.body);
    return new Response(JSON.stringify(out ?? []), { status: 200, headers: { "content-type": "application/json" } });
  }));
  return calls;
}
/** A site that works; override single functions per test. */
const base: Handler = (fn) => {
  if (fn === "core_enrol_get_users_courses") return COURSES;
  if (fn === "mod_assign_get_assignments") return { courses: [{ id: 1, assignments: [{ id: 11, cmid: 111, course: 1, name: "תרגיל 1", duedate: START + 30 * 86400 }] }, { id: 2, assignments: [] }], warnings: [] };
  if (fn === "core_calendar_get_action_events_by_timesort") return { events: [] };
  if (fn === "gradereport_user_get_grade_items") return { usergrades: [{ courseid: 1, gradeitems: [
    { id: 1, itemname: "תרגיל 1", itemtype: "mod", graderaw: 100, gradeformatted: "100.00", grademax: 100 },
    { id: 2, itemname: "תרגיל 2", itemtype: "mod", graderaw: null, gradeformatted: "-", grademax: 100 },
    { id: 3, itemname: "בוחן", itemtype: "mod", graderaw: 0, gradeformatted: "0.00", grademax: 100 },
  ] }] };
  if (fn === "mod_forum_get_forums_by_courses") return [
    { id: 501, course: 1, type: "news", name: "הודעות" }, { id: 502, course: 2, type: "general", name: "פורום שאלות" },
  ];
  if (fn === "mod_forum_get_forum_discussions" || fn === "mod_forum_get_forum_discussions_paginated") return { discussions: [{ id: 1, discussion: 900 + Number(0), name: "שלום", subject: "שלום", message: "<p>ברוכים הבאים</p>", userfullname: "מרצה", created: START, modified: START, timemodified: START }] };
  return [];
};

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await db.accounts.put(account); vi.unstubAllGlobals(); });

describe("Moodle sync edge cases", () => {
  it("token revoked before sync: prompt to reconnect, nothing on the device is deleted", async () => {
    await db.courses.put({ id: "acc:1", accountId: "acc", moodleId: 1, shortname: "x", fullname: "kept", courseHash: "h", role: "student", lastSync: 1 } as never);
    await db.grades.put({ id: "g1", courseId: "acc:1", name: "kept", value: 90 } as never);
    fakeMoodle((fn) => (fn === "core_enrol_get_users_courses" ? ex("invalidtoken", "Invalid token - token expired") : base(fn, new URLSearchParams())));
    await expect(syncAccount(account)).rejects.toBeInstanceOf(AuthExpiredError);
    expect((await db.accounts.get("acc"))?.status).toBe("expired");
    expect(await db.courses.get("acc:1")).toBeDefined();
    expect(await db.grades.get("g1")).toBeDefined();
  });

  it("token revoked midway: courses kept, account asks to reconnect (not a quiet partial sync)", async () => {
    await db.assignments.put({ id: "old", courseId: "acc:1", name: "ישן", duedate: 1 } as never);
    await db.grades.put({ id: "acc:1:9", courseId: "acc:1", itemId: 9, name: "ציון ישן", itemtype: "mod", raw: 88, min: 0, max: 100 } as never);
    let revoked = false;
    fakeMoodle((fn, b) => {
      if (fn === "core_enrol_get_users_courses") { const r = base(fn, b); revoked = true; return r; }
      return revoked && fn !== "core_enrol_get_enrolled_users" ? ex("invalidtoken") : base(fn, b);
    });
    await expect(syncAccount(account)).rejects.toBeInstanceOf(AuthExpiredError);
    const a = await db.accounts.get("acc");
    expect(a?.status).toBe("expired");
    expect(a?.lastSyncOk).toBeUndefined(); // not reported as a good sync
    expect(await db.courses.count()).toBe(2);
    expect(await db.assignments.get("old")).toBeDefined();
    expect((await db.grades.get("acc:1:9"))?.raw).toBe(88);
  });

  it("forums blocked in one course: the rest syncs, the account stays OK", async () => {
    fakeMoodle((fn, b) => {
      if (fn.startsWith("mod_forum_get_forum_discussions") && b.get("forumid") === "502") return ex("nopermissions", "forum web services disabled");
      return base(fn, b);
    });
    expect(await syncAccount(account)).toBe(2);
    const a = await db.accounts.get("acc");
    expect(a?.status).toBe("ok");
    expect(a?.partial).toContain("forums"); // one forum closed: marked, not fatal
    expect(await db.discussions.where("courseId").equals("acc:1").count()).toBe(1); // the other course's forum synced
    expect(await db.assignments.count()).toBe(1);
  });

  it("all forums open: nothing partial", async () => {
    fakeMoodle(base);
    await syncAccount(account);
    expect((await db.accounts.get("acc"))?.partial ?? []).not.toContain("forums");
  });

  it("one function switched off on the site is not an expired token", async () => {
    fakeMoodle((fn, b) => (fn === "mod_assign_get_assignments" ? { exception: "webservice_access_exception", errorcode: "accessexception", message: "Access control exception", debuginfo: "Access to the function mod_assign_get_assignments() is not allowed. The service linked to the user token does not contain the function." } : base(fn, b)));
    expect(await syncAccount(account)).toBe(2);
    const a = await db.accounts.get("acc");
    expect(a?.status).toBe("ok");
    expect(a?.partial).toContain("assignments");
    expect(a?.lastSyncOk).toBeGreaterThan(0);
  });

  it("grades with '-' and null stay ungraded; a real 0 stays 0", async () => {
    fakeMoodle(base);
    await syncAccount(account);
    const g = await db.grades.where("courseId").equals("acc:1").toArray();
    const by = (n: string) => g.find((x) => x.name === n);
    expect(by("תרגיל 1")?.raw).toBe(100);
    expect(by("תרגיל 2")?.raw).toBeNull(); // "-" in Moodle: not graded yet, not a zero
    expect(by("בוחן")?.raw).toBe(0); // a real zero stays a zero
  });

  it("network down (CORS / offline): sync fails without touching local data", async () => {
    await db.courses.put({ id: "acc:1", accountId: "acc", moodleId: 1, shortname: "x", fullname: "kept", courseHash: "h", role: "student", lastSync: 1 } as never);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(syncAccount(account)).rejects.toThrow();
    expect(await db.courses.get("acc:1")).toBeDefined();
    expect((await db.accounts.get("acc"))?.status).not.toBe("expired");
  });
});

describe("materials of courses never opened (their recordings)", () => {
  const course = (n: number, semester: string) => ({ id: `acc:${n}`, accountId: "acc", moodleId: n, shortname: "x", fullname: "x", courseHash: "h", role: "student", semester, lastSync: 1 }) as never;
  const contents: Handler = (fn, body) => (fn === "core_course_get_contents" ? [{ id: 5, name: "וידאו", summary: "", modules: [{ id: 50, name: "הרצאה 1", modname: "url", url: `https://moodle.example/${body.get("courseid")}` }] }] : []);
  it("reads only the ones missing here, counts down, and asks once", async () => {
    await db.accounts.update("acc", { status: "ok" } as never);
    await db.courses.bulkPut([course(21, "2026a"), course(22, "2026a")]);
    await db.sections.put({ id: "acc:21:1", courseId: "acc:21", name: "here", summary: "", modules: [] } as never);
    const calls = fakeMoodle(contents), left: number[] = [];
    await readMissingContents(["acc:21", "acc:22"], (n) => left.push(n));
    expect(left).toEqual([1, 0]);
    expect((await db.sections.where("courseId").equals("acc:22").toArray())[0].modules[0].name).toBe("הרצאה 1");
    expect((await db.sections.where("courseId").equals("acc:21").toArray())[0].name).toBe("here");
    await db.sections.clear();
    await readMissingContents(["acc:22"], () => {});
    expect(calls.filter((c) => c === "core_course_get_contents")).toHaveLength(1);
  });
  it("leaves a disconnected institution alone", async () => {
    await db.accounts.update("acc", { status: "expired" } as never);
    await db.courses.put(course(23, "2026a"));
    const calls = fakeMoodle(contents);
    await readMissingContents(["acc:23"], () => {});
    expect(calls).toEqual([]);
  });
});
