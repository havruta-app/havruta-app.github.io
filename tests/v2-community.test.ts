import { cleanScheme, modelKey } from "../src/grades/scheme";
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { db, getKV, setKV } from "../src/db/db";
import { createLocalCourse } from "../src/courses/local";
import { decodeItem, encodeItem } from "../src/share/codec";
import { cleanLinks, packUrl, validateShared, type SharedStarter } from "../src/share/payload";
import { buildStarter, importStarter, linksKey } from "../src/share/starter";
import { termOf } from "../src/study/syllabusParse";
import { cleanReview, mergeReviews, readReview, reviewEvent, reviewKey, summary, type Review } from "../src/social/reviews";
import { defaultDue, listEntries, listPrograms, minutesBetween, parseHours, progress, removeProgram, saveEntry, saveProgram, type Program } from "../src/life/hours";

const year = new Date().getFullYear() + 1;
const pack = (x: object = {}) => ({ v: 1, t: "starter", title: "Algo", course: "Algorithms", code: "234247", credits: 3, weights: [{ name: "Homework", kind: "homework", pct: 20 }, { name: "Exam", kind: "exam", pct: 80 }], magen: true, quotas: [], exams: [{ term: "a", date: `${year}-02-10`, time: "09:00" }], topics: ["Graphs", "Greedy"], links: [{ title: "Vis", url: "https://visualgo.net/en" }], ...x });
beforeEach(async () => { await Promise.all([db.kv.clear(), db.plannerItems.clear(), db.courses.clear()]); });

describe("starter pack", () => {
  it("survives a link round trip and drops anything unknown", async () => {
    const item = validateShared(pack({ emails: [{ email: "a@b.ac.il", name: "x" }], grade: 97, notes: "private" }))!;
    expect(JSON.stringify(item)).not.toMatch(/a@b|97|private/);
    expect(await decodeItem(await encodeItem(item))).toEqual(JSON.parse(JSON.stringify(item)));
    expect(validateShared({ v: 1, t: "starter", title: "x" })).toBeNull();
  });
  it("only takes safe https links", () => {
    expect(cleanLinks([{ url: "javascript:alert(1)" }, { url: "http://a.com" }, { url: "https://u:p@a.com/" }, { title: "ok", url: "https://a.com/x?token=s3cret" }, null]).map((l) => l.url).join()).not.toMatch(/javascript|http:|u:p|s3cret/);
    expect(packUrl("https://www.dropbox.com/s/x/a.pdf?rlkey=k1&st=zz")).toContain("rlkey=k1");
  });
  it("fills gaps without touching what the student set", async () => {
    const c = await createLocalCourse("Algorithms");
    await setKV(`grades.scheme.${c.id}`, { weights: [{ name: "Mine", kind: "exam", pct: 100 }], magen: false });
    await setKV(`grades.calc.${c.id}`, { manualWeight: 100 });
    await setKV("grades.meta", { [c.id]: { credits: 4, manual: 91 } });
    const p = validateShared(pack()) as SharedStarter;
    await importStarter(p, c.id, (x) => x); await importStarter(p, c.id, (x) => x);
    expect(await getKV(`grades.scheme.${c.id}`, null)).toMatchObject({ weights: [{ name: "Mine" }] });
    expect(await getKV(`grades.calc.${c.id}`, null)).toEqual({ manualWeight: 100 });
    expect(await getKV("grades.meta", {})).toEqual({ [c.id]: { credits: 4, manual: 91 } });
    expect((await getKV<{ custom: unknown[] }>(`syllabus.${c.id}`, { custom: [] })).custom).toHaveLength(2);
    expect(await getKV(linksKey(c.id), [])).toHaveLength(1);
    expect(await db.plannerItems.count()).toBe(1);
  });
  it("sets up an empty course and builds the same pack back, without personal data", async () => {
    const c = await createLocalCourse("Algorithms");
    await importStarter(validateShared(pack()) as SharedStarter, c.id, (x) => `Moed ${x}`);
    await setKV("grades.meta", { [c.id]: { credits: 3, manual: 91, attempts: [{ id: "1", term: "a", score: 77 }] } });
    const out = await buildStarter((await db.courses.get(c.id))!);
    expect(out).toMatchObject({ credits: 3, magen: true, topics: ["Graphs", "Greedy"], exams: [{ term: "a", date: `${year}-02-10` }] });
    expect(out.weights).toHaveLength(2); expect(JSON.stringify(out)).not.toMatch(/91|77/);
  });
  it("carries the exact weights, magen, midterm, minimum and sitting rule, never a grade", async () => {
    const a = await createLocalCourse("Calculus"), b = await createLocalCourse("Calculus 2");
    await setKV(modelKey(a.id), { v: 1, placed: { 7: "homework" }, components: [{ id: "homework", kind: "homework", weight: 15, rule: "mandatory", source: "manual", manualScore: 93 }, { id: "midterm", kind: "midterm", weight: 20, rule: "protective", source: "manual", manualScore: 71 }],
      finalExam: { sittings: { moedA: 83, moedB: 87 }, sittingPolicy: "best", minExamGrade: 55 } });
    const out = validateShared(JSON.parse(JSON.stringify(await buildStarter((await db.courses.get(a.id))!)))) as SharedStarter;
    expect(JSON.stringify(out)).not.toMatch(/93|71|83|87|placed|sittings/);
    await importStarter(out, b.id, (x) => x);
    const got = cleanScheme(await getKV(modelKey(b.id), null))!;
    expect(got.components.map((c) => [c.kind, c.weight, c.rule, c.manualScore])).toEqual([["homework", 15, "mandatory", undefined], ["midterm", 20, "protective", undefined]]);
    expect(got.finalExam).toEqual({ sittings: {}, sittingPolicy: "best", minExamGrade: 55 });
    // What a course already has stays.
    await importStarter({ ...out, weights: [{ name: "x", kind: "homework", pct: 50 }] }, a.id, (x) => x);
    expect(cleanScheme(await getKV(modelKey(a.id), null))!.components[0]).toMatchObject({ weight: 15, manualScore: 93 });
  });
  const exam = (id: string, title: string, day: string, courseId: string, x: object = {}) => db.plannerItems.put({ id, kind: "exam", title, courseId, due: new Date(`${year}-${day}T09:00`).getTime() / 1000, checklist: [], status: "todo", updatedAt: 1, ...x } as never);
  it("doesn't take a midterm for Moed A", async () => {
    const c = await createLocalCourse("Algorithms");
    await exam("1", "בוחן אמצע", "01-10", c.id); await exam("2", "מבחן מועד א׳", "02-10", c.id); await exam("3", "Exam", "03-10", c.id);
    expect((await buildStarter(c)).exams.map((e) => [e.term, e.date.slice(5)])).toEqual([["a", "02-10"], ["b", "03-10"]]);
  });
  it("doesn't double or revive exams, and uses untouched calculator values", async () => {
    const c = await createLocalCourse("Algorithms"), p = validateShared(pack({ exams: [{ term: "a", date: `${year}-02-03` }, { term: "b", date: `${year}-03-03` }] })) as SharedStarter;
    await exam("mine", "Algorithms moed A", "02-08", c.id); await exam(`syl:${c.id}:b`, "Moed B", "03-20", c.id, { deleted: true });
    await setKV(`grades.calc.${c.id}`, { target: 90, magen: false, manualWeight: 60, minExam: 0 }); await setKV(`grades.scheme.${c.id}`, { weights: [], magen: false, minExam: 60 });
    await db.sections.put({ id: "s", courseId: c.id, name: "Graphs", modules: [] } as never);
    await importStarter(p, c.id, (x) => x);
    expect((await db.plannerItems.toArray()).filter((x) => !x.deleted).map((x) => x.id)).toEqual(["mine"]);
    expect(await getKV(`grades.calc.${c.id}`, null)).toMatchObject({ target: 90, manualWeight: 80 });
    expect(await getKV(`grades.scheme.${c.id}`, null)).toMatchObject({ weights: [{ pct: 20 }, { pct: 80 }], minExam: 60 });
    expect((await getKV<{ custom: { title: string }[] }>(`syllabus.${c.id}`, { custom: [] })).custom.map((x) => x.title)).toEqual(["Greedy"]);
  });
  it("reads the sitting from a title", () => { expect([termOf("מבחן מועד ב׳"), termOf("Exam moed A"), termOf("Midterm")]).toEqual(["b", "a", null]); });
});

describe("course reviews", () => {
  const ck = "c".repeat(64), body = { hours: 8, fair: 4, material: 5, rec: true, tip: "Start early", sem: "2026-A" };
  it("signs with a separate key per course", async () => {
    const sk = generateSecretKey(), a = getPublicKey(await reviewKey(sk, ck)), b = getPublicKey(await reviewKey(sk, "d".repeat(64)));
    expect(new Set([a, b, getPublicKey(sk)]).size).toBe(3); expect(getPublicKey(await reviewKey(sk, ck))).toBe(a);
  });
  it("rejects forged, foreign and out of range reviews", () => {
    const sk = generateSecretKey(), ev = reviewEvent(sk, ck, body);
    expect(readReview(ev, ck)?.value).toMatchObject({ ...body, sem: "2026A" });
    expect(readReview(ev, "d".repeat(64))).toBeNull();
    expect(readReview({ ...JSON.parse(JSON.stringify(ev)), content: JSON.stringify({ ...body, fair: 1 }) }, ck)).toBeNull();
    expect(readReview(reviewEvent(sk, ck, { ...body, fair: 99 }), ck)).toBeNull();
    expect(readReview(reviewEvent(sk, ck, body, Math.floor(Date.now() / 1000) + 9 * 86400), ck)).toBeNull();
    expect(cleanReview({ ...body, tip: "a\u202eb\n" + "x".repeat(999) })!.tip!.length).toBeLessThanOrEqual(280);
  });
  it("keeps the newest review per student, including a withdrawal", () => {
    const sk = generateSecretKey(), at = Math.floor(Date.now() / 1000) - 100, r = (b: typeof body | null, t: number) => readReview(reviewEvent(sk, ck, b, t), ck)!;
    const s = mergeReviews(mergeReviews({}, [r(body, at), r({ ...body, fair: 2 }, at + 5)]), [r(body, at)]);
    expect(Object.values(s)).toHaveLength(1); expect(Object.values(s)[0]).toMatchObject({ fair: 2 });
    expect(Object.values(mergeReviews(s, [r(null, at + 9)]))[0]).toMatchObject({ gone: true });
  });
  it("averages", () => {
    expect(summary([{ ...body } as Review, { ...body, hours: 4, rec: false } as Review])).toEqual({ n: 2, hours: 6, fair: 4, material: 5, rec: 50 });
    expect(summary([]).rec).toBe(0);
  });
});

describe("scholarship hours", () => {
  const p: Program = { id: "p", name: "Perach", target: 120, due: "2027-06-30", createdAt: 1 };
  it("measures time, also past midnight", () => {
    expect([minutesBetween("16:00", "18:30"), minutesBetween("23:00", "01:00"), minutesBetween("10:00", "10:00"), minutesBetween("", "10:00")]).toEqual([150, 120, null, null]);
    expect(["2", "2.5", "2,5", "2:30", "0", "25", "abc", ""].map(parseHours)).toEqual([120, 150, 150, 150, null, null, null, null]);
  });
  it("suggests a weekly pace", () => {
    const e = [{ id: "1", p: "p", date: "2027-01-01", min: 74 * 60, what: "x" }];
    expect(progress(p, e, new Date(2027, 5, 17))).toEqual({ done: 4440, left: 2760, pct: 61, pace: 23, late: false });
    expect(progress(p, e, new Date(2027, 6, 1))).toMatchObject({ pace: null, late: true });
    expect(progress({ ...p, target: 74 }, e, new Date(2027, 6, 1))).toMatchObject({ left: 0, pct: 100, late: false });
    expect(defaultDue(new Date(2026, 11, 1))).toBe("2027-06-30");
  });
  it("deletes a program with its hours", async () => {
    await saveProgram(p); await saveEntry({ id: "1", p: "p", date: "2027-01-01", min: 60, what: "x" });
    expect(await listEntries()).toHaveLength(1);
    await removeProgram("p"); expect(await listPrograms()).toEqual([]); expect(await listEntries()).toEqual([]);
  });
});

describe("backup and reserve duty", () => {
  it("leaves catch-up tasks out, so a backup doesn't show service dates", async () => {
    const { exportSnapshot } = await import("../src/db/snapshot");
    for (const id of ["catchup:x:2026-12-01", "plain"]) await db.plannerItems.put({ id, kind: "task", title: id, due: 1, checklist: [], status: "todo", updatedAt: 1 } as never);
    const snap = await exportSnapshot();
    expect(snap.plannerItems.some((p) => p.id === "plain")).toBe(true);
    expect(JSON.stringify(snap)).not.toContain("catchup:");
  });
});
