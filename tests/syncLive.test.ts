// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setKV } from "../src/db/db";
import { withVersion, type Note } from "../src/notes/notes";
import { leftAt } from "../src/pdf-studio/lastPage";
import { getRun, msLeft, pauseFocus, resumeFocus, startFocus, stopFocus, takeRun, tick } from "../src/planner/focusRun";
import { countClashes } from "../src/sync/Clashes";
import { setMeta } from "../src/sync/device";
import { mergeShard, liveRecs, putLive, stampAll } from "../src/sync/local";
import { applyTimer, elsewhere, pdfElsewhere, placeOf, seenElsewhere, startLive, toRun, toTimer, type Timer } from "../src/sync/live";
import { blocks, copies, keepBoth, keepOne, pairOf, settle, weave } from "../src/sync/noteConflict";
import { LIVE } from "../src/sync/tables";

const me = { id: "phone1", name: "טלפון", type: "phone" as const, officeMode: false, lockAfter: 10 }, MIN = 60_000;
vi.mock("../src/components/fx", () => ({ confetti: () => {}, toast: () => {} }));
/** What another device wrote, as it arrives. */
const from = async (dev: string, id: string, v: unknown, at = Date.now()) => { const { packHlc } = await import("../src/sync/hlc"); const all = await liveRecs(db); await mergeShard(db, LIVE, { ...all, [id]: { hlc: packHlc({ ts: at, n: 0, dev }), v } }, { me, now: at, away: false, nameOf: (d: string) => d, copyTitle: (t: string) => t } as never); };
const note = (id: string, body: string, o: Partial<Note> = {}): Note => ({ id, courseId: "general", title: "סיכום", body, tags: [], versions: [], createdAt: 1, updatedAt: 1, ...o });

let stop: (() => void) | undefined;
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); localStorage.clear(); localStorage.setItem("havruta.focus.muted", "1"); takeRun(null); await setMeta("deviceId", me.id); await setMeta("deviceName", me.name); location.hash = ""; });
afterEach(() => { stop?.(); stop = undefined; vi.useRealTimers(); });

describe("the focus timer on every device", () => {
  const T = 1_700_000_000_000;
  it("start, pause, go on and stop are written, and the end of a phase is not", async () => {
    stop = startLive(me); const said = async () => { await new Promise((r) => setTimeout(r, 30)); return (await liveRecs(db)).timer; };
    startFocus({ workMin: 25, restMin: 5, courseId: "c1" }); const a = await said(); expect(a.v).toMatchObject({ status: "running", mode: "focus", courseId: "c1", endsAt: getRun()!.endsAt });
    pauseFocus(); expect((await said()).v).toMatchObject({ status: "paused" }); resumeFocus(); const b = await said(); expect(b.v).toMatchObject({ status: "running" });
    tick(getRun()!.endsAt!); expect(getRun()!.phase).toBe("rest"); expect((await said()).hlc).toBe(b.hlc);
    await stopFocus(); expect((await said()).v).toEqual({ status: "idle", mode: "focus" });
  });
  it("shows the same end here as there, to the millisecond, and follows a pause and a stop", async () => {
    const now = Date.now(), run = { phase: "work" as const, endsAt: now + 20 * MIN, left: 0, workMin: 25, restMin: 5, startedAt: now - 5 * MIN };
    await from("laptop1", "timer", toTimer(run)); await applyTimer(me.id); expect(getRun()).toMatchObject({ endsAt: run.endsAt, phase: "work" });
    await from("laptop1", "timer", toTimer({ ...run, endsAt: null, left: 7 * MIN }), now + 5); await applyTimer(me.id); expect(getRun()!.endsAt).toBeNull(); expect(msLeft()).toBe(7 * MIN);
    await from("laptop1", "timer", toTimer(null), now + 9); await applyTimer(me.id); expect(getRun()).toBeNull();
    startFocus({ workMin: 1, restMin: 1 }); await applyTimer(me.id); expect(getRun()).not.toBeNull(); // the old news doesn't stop a new one
  });
  it("arriving late: in the break it is a break, after it nothing", () => {
    const v: Timer = { status: "running", mode: "focus", startedAt: T, endsAt: T + 25 * MIN, workMin: 25, restMin: 5 };
    expect(toRun(v, T + 27 * MIN)).toMatchObject({ phase: "rest", endsAt: T + 30 * MIN }); expect(toRun(v, T + 31 * MIN)).toBeNull();
    expect(toRun({ ...v, endsAt: "x" as never }, T)).toBeNull(); expect(toRun({ ...v, endsAt: T + 1e12 }, T)).toBeNull(); expect(toTimer({ phase: "rest", endsAt: 1, left: 0, workMin: 50, restMin: 20, startedAt: 0 }).mode).toBe("longBreak");
  });
  it("both devices finish it: the minutes are counted once", async () => {
    const run = { phase: "work" as const, endsAt: T + MIN, left: 0, workMin: 1, restMin: 1, startedAt: T };
    takeRun(run); tick(T + MIN + 300); const first = getRun(); takeRun(run); tick(T + MIN + 700); expect(getRun()).toEqual(first); // and the break ends together
    await new Promise((r) => setTimeout(r, 30)); expect(await db.studySessions.count()).toBe(1);
  });
});

describe("the page of a PDF", () => {
  it("is written two seconds after the last page turned", async () => {
    stop = startLive(me); leftAt("f1", 3); leftAt("f1", 4); await new Promise((r) => setTimeout(r, 300)); expect((await liveRecs(db))["pdf:f1"]).toBeUndefined();
    await vi.waitFor(async () => expect((await liveRecs(db))["pdf:f1"]?.v).toMatchObject({ page: 4, deviceName: "טלפון" }), { timeout: 4000 });
  });
  it("another device's later page is offered once, and this device's own never", async () => {
    await from("laptop1", "pdf:f1", { page: 11, deviceName: "לפטופ", at: 1 }); expect(await pdfElsewhere("f1")).toMatchObject({ page: 11, deviceName: "לפטופ" }); expect(await pdfElsewhere("f1")).toBeNull();
    await putLive(db, "pdf:f1", { page: 2, deviceName: "טלפון", at: 2 }, me.id, Date.now() + 50); expect(await pdfElsewhere("f1")).toBeNull(); expect(await pdfElsewhere("none")).toBeNull();
  });
});

describe("continue where you left off", () => {
  it("only places of the student's own: nothing of the staff, the administration or reserve duty", async () => {
    await db.courses.bulkPut([{ id: "c1", fullname: "אלגברה", shortname: "אלגברה" }, { id: "c2", fullname: "מתרגל", shortname: "מתרגל", role: "staff" }] as never); await db.notes.put(note("n1", "x"));
    expect(await placeOf("#/course/c1?tab=files")).toMatchObject({ route: "#/course/c1", courseId: "c1" }); expect(await placeOf("#/notebooks/general/n1")).toMatchObject({ title: "סיכום", noteId: "n1" });
    for (const h of ["#/course/c2", "#/admin", "#/miluim", "#/mail", "#/grades", "#/settings", "#/groups/abc", "", "#/s/abc", "#/pdf/m/c1?u=https://x/?token=1"]) expect(await placeOf(h), h).toBeNull();
  });
  it("shown when the other device was later, until it is used or closed", async () => {
    await db.notes.put(note("n1", "x")); const v = { route: "#/notebooks/general/n1", title: "סיכום", noteId: "n1", deviceName: "לפטופ" }, now = Date.now();
    await from("laptop1", "activity:laptop1", { ...v, at: now }, now); expect(await elsewhere(now)).toMatchObject({ title: "סיכום", deviceName: "לפטופ" });
    expect(await elsewhere(now + 2 * 86_400_000)).toBeNull(); await db.notes.update("n1", { deleted: true }); expect(await elsewhere(now)).toBeNull(); await db.notes.update("n1", { deleted: false });
    await seenElsewhere((await elsewhere(now))!.hlc); expect(await elsewhere(now)).toBeNull();
    await from("laptop1", "activity:laptop1", { ...v, at: now + 9 }, now + 9); expect(await elsewhere(now)).not.toBeNull();
    await putLive(db, `activity:${me.id}`, { ...v, at: now + 20 }, me.id, now + 20); expect(await elsewhere(now)).toBeNull();
    await from("laptop1", "activity:laptop1", { ...v, route: "javascript:alert(1)", at: now + 90 }, now + 90); expect(await elsewhere(now)).toBeNull();
  });
});

describe("two versions of a note", () => {
  const A = "כותרת\n\nפסקה א\nמשותף\nרק אצלי\nסוף", B = "כותרת\n\nפסקה א ששונתה\nמשותף\nסוף\nועוד";
  const seed = async (o: Partial<Note> = {}) => { await db.notes.bulkPut([note("n1", A), note("cf-1", B, { title: "סיכום (עותק מתנגש — לפטופ (ישן))", conflictOf: "n1", conflictDeviceName: "לפטופ (ישן)", conflictDeviceId: "laptop1", conflictKeptName: "טלפון", conflictKeptId: me.id, conflictDetectedAt: 5, ...o })]); return (await pairOf("n1", me.id))!; };
  it("compares line by line, and puts back together exactly what was chosen", () => {
    const l = blocks(A, B); expect(l.filter((b) => !("same" in b))).toHaveLength(3); expect(weave(l, () => ({ mine: true, theirs: false }))).toBe(A); expect(weave(l, () => ({ mine: false, theirs: true }))).toBe(B);
    const both = weave(l, () => ({ mine: true, theirs: true })).split("\n"); for (const x of [...A.split("\n"), ...B.split("\n")]) expect(both).toContain(x);
    for (const [a, b] of [["", "x"], ["x", ""], ["a\na\na", "a\na"], ["a", "b"], ["", ""]]) { const m = blocks(a, b); expect(weave(m, () => ({ mine: true, theirs: false })), a).toBe(a || (b ? "" : "")); expect(weave(m, () => ({ mine: false, theirs: true })), b).toBe(b); }
  });
  it("knows which one was written here, from either note", async () => {
    expect((await seed()).here).toBe("note"); expect((await pairOf("cf-1", me.id))!.note.id).toBe("n1"); expect((await pairOf("n1", "laptop1"))!.here).toBe("copy"); expect((await pairOf("n1", "tablet1"))!.here).toBeNull(); expect(await countClashes()).toBe(1);
  });
  it("keeping one keeps the other's text in the history", async () => {
    await keepOne(await seed(), "copy"); const n = (await db.notes.get("n1"))!; expect(n).toMatchObject({ body: B, title: "סיכום" }); expect(n.versions.map((v) => v.body)).toContain(A); expect((await db.notes.get("cf-1"))!.deleted).toBe(true); expect(await copies()).toEqual([]);
    await keepOne(await seed(), "note"); const m = (await db.notes.get("n1"))!; expect(m.body).toBe(A); expect(m.versions.map((v) => v.body)).toContain(B); void withVersion;
  });
  it("merged: one note, both earlier texts in its history", async () => { await seed(); await settle("n1", "cf-1", { title: "סיכום", body: "חדש" }); const n = (await db.notes.get("n1"))!; expect(n.body).toBe("חדש"); expect(n.versions.map((v) => v.body)).toEqual([B, A]); });
  it("kept apart: two ordinary notes", async () => { await seed(); await keepBoth("cf-1"); const c = (await db.notes.get("cf-1"))!; expect(Object.keys(c).filter((k) => k.startsWith("conflict"))).toEqual([]); expect(c.body).toBe(B); expect(await pairOf("n1", me.id)).toBeNull(); });
  it("the first note was deleted meanwhile: the copy stays, and nothing breaks", async () => { await seed(); await db.notes.update("n1", { deleted: true }); expect(await pairOf("cf-1", me.id)).toBeNull(); await keepBoth("cf-1"); expect((await db.notes.get("cf-1"))!.body).toBe(B); });
});
it("grade rules that wait for a choice are counted", async () => { await setKV("private.syncClash.grades.scheme.c1", { key: "grades.scheme.c1", value: {}, deviceName: "x", at: 1 }); expect(await countClashes()).toBe(1); void stampAll; });
