import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, getKV, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { exportSnapshot, importSnapshot, type Snapshot } from "../src/db/snapshot";
import { mergeDated, mergeNote, mergeSyllabus } from "../src/db/merge";
import { bringBack, copyDays, keepCopy } from "../src/backup/copies";
import { identity } from "../src/social/nostr";
import { deleteCard } from "../src/study/deleteCard";
import { dueBetween, getOverrides, setOverride } from "../src/reminders";
import { syncAccount, syncGrades } from "../src/moodle/sync";
import type { Note } from "../src/notes/notes";

const note = (over: Partial<Note>): Note => ({ id: "n", courseId: "c", title: "t", body: "", tags: [], versions: [], createdAt: 1, updatedAt: 1, ...over });
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await vault.create("123456"); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("one thing edited on two devices", () => {
  it("keeps the older text of a note as an earlier version, the same on both sides", () => {
    const pc = note({ body: "from the computer", updatedAt: 20 }), phone = note({ body: "from the phone", updatedAt: 10 });
    const m = mergeNote(pc, phone);
    expect(m.body).toBe("from the computer");
    expect(m.versions.map((v) => v.body)).toEqual(["from the phone"]);
    expect(mergeNote(phone, pc)).toEqual(m);
    expect(mergeNote(m, pc)).toEqual(m); // merging again adds nothing
    expect(mergeNote(phone, m)).toEqual(m);
  });
  it("does so in a real merge", async () => {
    await db.notes.put(note({ body: "phone text", updatedAt: 10 }));
    const s = await exportSnapshot();
    await db.notes.put(note({ body: "computer text", updatedAt: 20 }));
    await importSnapshot(s);
    const n = (await db.notes.get("n"))!;
    expect([n.body, n.versions[0].body]).toEqual(["computer text", "phone text"]);
  });
  it("joins syllabus marks topic by topic, and a removed topic stays removed", () => {
    const a = { items: { "m:1": { status: "mastered" as const, at: 50 }, "m:2": { status: "started" as const, at: 5 } }, custom: [{ id: "x", title: "X" }, { id: "y", title: "Y" }], examDate: 7, examAt: 60, updatedAt: 60 };
    const b = { items: { "m:1": { status: "started" as const, at: 10 }, "m:2": { status: "reviewed" as const, at: 90 } }, custom: [{ id: "y", title: "Y" }, { id: "z", title: "Z" }], gone: { x: 80 }, examDate: 3, updatedAt: 90 };
    const m = mergeSyllabus(a, b);
    expect([m.items["m:1"].status, m.items["m:2"].status, m.examDate]).toEqual(["mastered", "reviewed", 7]);
    expect(m.custom.map((c) => c.id).sort()).toEqual(["y", "z"]);
    expect(mergeSyllabus(b, a)).toEqual(m);
  });
  it("joins personal deadlines, and one taken back does not return", async () => {
    expect(mergeDated({ a: { updatedAt: 5 }, b: { updatedAt: 1 } }, { a: { updatedAt: 9 }, c: { updatedAt: 1 } }, { b: 2 })).toEqual({ a: { updatedAt: 9 }, c: { updatedAt: 1 } });
    const o = (at: number) => ({ customDue: 1, originalDue: 2, reason: "extension" as const, updatedAt: at });
    await setOverride("one", o(5)); await setOverride("two", o(5));
    const s = await exportSnapshot();
    await setOverride("one", null); await setOverride("three", o(6));
    await importSnapshot(s);
    expect(Object.keys(await getOverrides()).sort()).toEqual(["three", "two"]);
  });
});

describe("a deleted card", () => {
  it("stays deleted after a merge, and leaves the other device too; one brought back stays", async () => {
    const c = (id: string) => ({ id, courseId: "c", front: id, back: "b", updatedAt: 5 }) as never;
    await db.flashcards.bulkPut([c("a"), c("b")]);
    const before = await exportSnapshot();
    await deleteCard("a");
    await importSnapshot(before);
    expect((await db.flashcards.toArray()).map((x) => x.id)).toEqual(["b"]);
    const after = await exportSnapshot();
    await db.kv.clear(); await vault.create("123456"); await db.flashcards.put(c("a")); // the other device
    await importSnapshot(after);
    expect((await db.flashcards.toArray()).map((x) => x.id)).toEqual(["b"]);
    await db.flashcards.put({ ...(c("a") as object), updatedAt: Date.now() + 1000 } as never); // undo
    await importSnapshot(after);
    expect(await db.flashcards.count()).toBe(2);
  });
});

describe("a site only the computer can read", () => {
  const account = { id: "s:1", institutionId: "s", userId: 1, fullname: "x", siteUrl: "https://s", tokenRef: "", authMode: "extension-session", status: "ok", createdAt: 1, lastSyncOk: 500 };
  it("its changed grades and its shorter assignment list reach the phone", async () => {
    vi.stubGlobal("document", { documentElement: { dataset: { havrutaExtension: "1" } } });
    await db.accounts.put(account as never);
    await db.courses.put({ id: "s:1:2", accountId: "s:1", moodleId: 2, fullname: "C", lastSync: 100 } as never);
    await db.grades.put({ id: "s:1:2:3", courseId: "s:1:2", itemId: 3, raw: 90, max: 100, min: 0, name: "q" } as never);
    await db.assignments.put({ id: "s:1:2:7", courseId: "s:1:2", assignId: 7, name: "stays" } as never);
    const s = await exportSnapshot();
    vi.stubGlobal("document", { documentElement: { dataset: {} } }); // now the phone, with an older copy
    await db.courses.update("s:1:2", { lastSync: 50 });
    await db.grades.update("s:1:2:3", { raw: 60 });
    await db.assignments.put({ id: "s:1:2:8", courseId: "s:1:2", assignId: 8, name: "deleted in Moodle" } as never);
    await importSnapshot(s);
    expect(await db.grades.get("s:1:2:3")).toMatchObject({ raw: 90, isNew: true });
    expect((await db.assignments.toArray()).map((a) => a.name)).toEqual(["stays"]);
  });
});

describe("Moodle's answers", () => {
  const acc = { id: "t:1", institutionId: "t", userId: 1, fullname: "x", siteUrl: "https://t.example", tokenRef: "moodle:t:1", createdAt: 1 } as never;
  it("an assignment removed in Moodle disappears here", async () => {
    await vault.set("moodle:t:1", "tok"); await db.accounts.put(acc);
    let list = [{ id: 1, cmid: 11, name: "one", intro: "", duedate: 4e9 }, { id: 2, cmid: 12, name: "two", intro: "", duedate: 4e9 }];
    vi.stubGlobal("fetch", async (_u: string, i: { body: URLSearchParams }) => {
      const f = i.body.get("wsfunction");
      const j = f === "core_enrol_get_users_courses" ? [{ id: 5, shortname: "c", fullname: "C" }] : f === "mod_assign_get_assignments" ? { courses: [{ id: 5, assignments: list }] } : { events: [], courses: [], usergrades: [], forums: [] };
      return { ok: true, status: 200, json: async () => j };
    });
    await syncAccount(acc); expect(await db.assignments.count()).toBe(2);
    list = list.slice(0, 1); await syncAccount(acc);
    expect((await db.assignments.toArray()).map((a) => a.name)).toEqual(["one"]);
    list = []; await syncAccount(acc);
    expect(await db.assignments.count()).toBe(1); // an empty answer is not believed at once
  });
  it("an empty grade report is believed only when it is still empty another time", async () => {
    await vault.set("moodle:t:1", "tok"); await db.accounts.put(acc);
    await db.courses.put({ id: "t:1:5", accountId: "t:1", moodleId: 5, fullname: "C" } as never);
    await db.grades.put({ id: "t:1:5:1", courseId: "t:1:5", itemId: 1, raw: 80 } as never);
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => ({ usergrades: [] }) }));
    await syncGrades(acc); await syncGrades(acc);
    expect(await db.grades.count()).toBe(1);
    await setKV("moodle.seen.empty.grades.t:1:5", Date.now() - 13 * 3600_000);
    await syncGrades(acc);
    expect(await db.grades.count()).toBe(0);
  });
  it("a deadline past the calendar's reach is listed, and one inside it without an event is not", async () => {
    const now = Math.floor(Date.now() / 1000);
    await db.accounts.put({ id: "t:1", lastSyncOk: Date.now(), partial: [] } as never);
    await db.courses.put({ id: "t:1:5", accountId: "t:1", moodleId: 5, fullname: "C", role: "student" } as never);
    for (const [n, d] of [[9, 130], [8, 20]]) await db.assignments.put({ id: `t:1:5:${n}`, courseId: "t:1:5", assignId: n, cmid: n, name: `in ${d}`, intro: "", duedate: now + d * 86400 } as never);
    expect((await dueBetween(now, now + 200 * 86400)).map((x) => x.name)).toEqual(["in 130"]);
  });
});

describe("keys", () => {
  it("two saved at once are both kept", async () => { await Promise.all([vault.set("a", "1"), vault.set("b", "2"), vault.remove("c")]); expect((await vault.list()).sort()).toEqual(["a", "b"]); });
  it("an identity asked for twice at once is one identity", async () => { const [x, y] = await Promise.all([identity(), identity()]); expect(x.pk).toBe(y.pk); expect((await identity()).pk).toBe(x.pk); });
});

describe("copies from before a merge", () => {
  it("one a day, three days, and one can be brought back without losing what came after", async () => {
    const day = (n: number) => new Date(2026, 11, n, 9).getTime();
    await setKV("backup.preMerge", {});
    await db.notes.put(note({ body: "good text", updatedAt: 1 }));
    await db.flashcards.put({ id: "f", courseId: "c", front: "Q", back: "A", updatedAt: 1, reps: 1 } as never);
    await setKV("syllabus.c", { items: { "c:x": { status: "mastered" } }, custom: [{ id: "x", title: "X" }] });
    await keepCopy(day(1));
    await db.notes.put(note({ body: "spoiled", updatedAt: 2 }));
    await db.notes.put(note({ id: "later", body: "new", updatedAt: 2 }));
    await db.flashcards.update("f", { front: "?", reps: 9 });
    await setKV("syllabus.c", { items: {}, custom: [], gone: { x: 5 } });
    await keepCopy(day(1) + 3600_000);
    expect(await copyDays()).toEqual(["2026-12-01"]);
    expect(await getKV("backup.preMerge", null)).toBeNull();
    expect(await bringBack("2026-12-01")).toBe(3);
    const n = (await db.notes.get("n"))!;
    expect([n.body, n.versions.map((v) => v.body)]).toEqual(["good text", ["spoiled"]]);
    expect(await db.notes.get("later")).toBeTruthy();
    expect(await db.flashcards.get("f")).toMatchObject({ front: "Q", reps: 9 });
    const syl = await getKV<{ items: Record<string, { status: string }>; custom: { id: string; title: string }[] }>("syllabus.c", null as never);
    expect(syl.custom.map((c) => c.title)).toEqual(["X"]);
    expect(syl.items[`c:${syl.custom[0].id}`].status).toBe("mastered");
    for (const d of [2, 3, 4]) await keepCopy(day(d));
    expect(await copyDays()).toEqual(["2026-12-04", "2026-12-03", "2026-12-02"]);
    expect(((await exportSnapshot()) as Snapshot).kv.some((r) => r.key.startsWith("backup."))).toBe(false);
  });
});
