// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { allModels, loadScheme, updateScheme } from "../src/components/useScheme";
import { db, getKV, isDeviceLocalKey, setKV, type Grade } from "../src/db/db";
import { isGradeKey } from "../src/db/snapshot";
import { gradeRows } from "../src/grades/overview";
import { modelKey } from "../src/grades/scheme";
import { applySyllabus } from "../src/study/syllabusApply";
import { parseSyllabus } from "../src/study/syllabusParse";

const g = (itemId: number, name: string, raw: number | null, weight?: number): Grade => ({ id: `c:${itemId}`, courseId: "c", itemId, name, itemtype: "mod", itemmodule: "assign", weight, raw, min: 0, max: 100 }) as Grade;
const items = [g(1, "תרגיל 1", 90, 0.3), g(2, "מבחן", null, 0.7)], meta = { c: { credits: 4, attempts: [{ id: "a", term: "a" as const, score: 58 }, { id: "b", term: "b" as const, score: 81 }], attemptRule: "last" as const } };
const course = { id: "c", fullname: "C", semester: "2026A" } as never;
beforeEach(async () => {
  await db.kv.clear(); await db.grades.clear(); await db.grades.bulkPut(items);
  await setKV("grades.meta", meta); await setKV("grades.calc.c", { target: 85, magen: true, manualWeight: 60, minExam: 55 }); await setKV("grades.quota.c", { "mod:assign": { dropLowest: 1 } });
});

describe("a student from before the breakdown", () => {
  it("opening the course writes nothing and the average stays the same", async () => {
    const before = JSON.stringify(await db.kv.toArray()), { model, saved } = await loadScheme("c", items);
    expect(saved).toBe(false); expect(model.finalExam).toEqual({ sittings: { moedA: 58, moedB: 81 }, sittingPolicy: "last", minExamGrade: 55 });
    expect(model.components).toMatchObject([{ kind: "homework", weight: 30, rule: "protective" }]);
    expect(JSON.stringify(await db.kv.toArray())).toBe(before); expect(await allModels()).toEqual({});
    expect(gradeRows([course], items, meta, {}, await allModels())[0].final).toBe(81);
  });
  it("the first change saves the suggestion with it, and the old records stay as they were", async () => {
    await Promise.all([updateScheme("c", (s) => ({ ...s, finalExam: { ...s.finalExam, sittingPolicy: "best" } })), updateScheme("c", (s) => ({ ...s, components: s.components.map((c) => ({ ...c, weight: 25 })) }))]);
    const m = (await allModels()).c; expect(m.finalExam.sittingPolicy).toBe("best"); expect(m.components[0].weight).toBe(25); // two quick changes, both kept
    expect(await getKV("grades.meta", {})).toEqual(meta); expect(await getKV("grades.calc.c", {})).toMatchObject({ target: 85, magen: true });
    expect(gradeRows([course], items, meta, {}, await allModels())[0].final).toBe(Math.round(0.25 * 90 + 0.75 * 81));
  });
  it("a scanned syllabus sets weights and magen, and keeps typed grades", async () => {
    await updateScheme("c", (s) => ({ ...s, components: s.components.map((c) => ({ ...c, source: "manual", manualScore: 77 })), placed: { 1: "homework" } }));
    await applySyllabus("c", parseSyllabus("תרגילי בית 15% (תקף), מבחן אמצע 20% (מגן), מבחן סופי 65%"), (x) => x);
    const m = (await allModels()).c;
    expect(m.components.map((c) => [c.kind, c.weight, c.rule, c.manualScore])).toEqual([["homework", 15, "mandatory", 77], ["midterm", 20, "protective", undefined]]);
    expect(m.placed).toEqual({ 1: "homework" }); expect(m.finalExam.sittings).toEqual({ moedA: 58, moedB: 81 });
  });
  it("travels in the backup, sealed like every grade", () => { expect(isDeviceLocalKey(modelKey("c"))).toBe(false); expect(isGradeKey(modelKey("c"))).toBe(true); });
});
