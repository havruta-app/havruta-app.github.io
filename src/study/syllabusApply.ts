/** Saves the parts of a scanned syllabus the student approved. Nothing here runs without the review step. */
import { db, getKV, setKV, type PlannerItem } from "../db/db";
import { groupsOf, quotaKey, type QuotaRules } from "../grades/quota";
import type { SyllabusState } from "../notes/syllabus";
import { kindOfPart, type PartKind, type SyllabusDraft, type Weight } from "./syllabusParse";

export const schemeKey = (courseId: string) => `grades.scheme.${courseId}`;
export interface Scheme { weights: Weight[]; magen: boolean; minExam?: number }

export async function applySyllabus(courseId: string, d: SyllabusDraft, examTitle: (term: string) => string, now = Date.now()): Promise<PartKind[]> {
  const skipped: PartKind[] = [];
  if (d.weights.length || d.magen || d.minExam !== undefined) {
    const old = await getKV<Scheme | null>(schemeKey(courseId), null);
    const scheme = { weights: d.weights.length ? d.weights : old?.weights ?? [], magen: d.magen || !!old?.magen, minExam: d.minExam ?? old?.minExam } satisfies Scheme;
    const exam = d.weights.filter((w) => w.kind === "exam").sort((a, b) => b.pct - a.pct)[0];
    const calc = await getKV<Record<string, unknown>>(`grades.calc.${courseId}`, {});
    await setKV(`grades.calc.${courseId}`, { ...calc, ...(exam ? { manualWeight: exam.pct } : {}), ...(d.magen ? { magen: true } : {}), ...(d.minExam !== undefined ? { minExam: d.minExam } : {}) });
    await setKV(schemeKey(courseId), scheme); // last: the open calculator reloads when this changes
  }
  if (d.quotas.length) {
    const groups = groupsOf(await db.grades.where("courseId").equals(courseId).toArray());
    const rules = { ...(await getKV<QuotaRules>(quotaKey(courseId), {})) };
    for (const { kind, ...rule } of d.quotas) {
      const key = groups.find((g) => g.name && kindOfPart(g.name) === kind)?.key ?? (kind === "homework" ? "mod:assign" : kind === "quiz" ? "mod:quiz" : undefined);
      if (key) rules[key] = { ...rules[key], ...rule }; else skipped.push(kind);
    }
    await setKV(quotaKey(courseId), rules);
  }
  if (d.topics.length || d.exams.length) {
    const key = `syllabus.${courseId}`, s = await getKV<SyllabusState>(key, { items: {}, custom: [] });
    const have = new Set(s.custom.map((c) => c.title));
    const at = (e: { date: string; time?: string }) => new Date(`${e.date}T${e.time ?? "09:00"}`).getTime();
    const next = d.exams.map(at).filter((x) => x > now).sort((a, b) => a - b)[0];
    await setKV(key, { ...s, custom: [...s.custom, ...d.topics.filter((x) => !have.has(x)).map((title) => ({ id: crypto.randomUUID(), title }))], ...(next ? { examDate: next } : {}), updatedAt: now });
    // A fixed id per sitting: scanning again moves the exam instead of adding another one.
    // What the student added to it (steps, notes, a reminder) stays.
    for (const e of d.exams) {
      const id = `syl:${courseId}:${e.term}`, old = await db.plannerItems.get(id), due = Math.floor(at(e) / 1000);
      await db.plannerItems.put({
        kind: "exam", checklist: [], status: "todo", ...old, ...(old?.endAt ? { endAt: due + (old.endAt - old.due) } : {}),
        id, title: old?.title ?? examTitle(e.term), courseId, due, allDay: !e.time, deleted: undefined, updatedAt: now,
      } as PlannerItem);
    }
  }
  if (d.emails.length) {
    const key = `staff.manual.${courseId}`, old = await getKV<{ email: string; name: string }[]>(key, []);
    const have = new Set(old.map((x) => x.email.toLowerCase()));
    await setKV(key, [...old, ...d.emails.filter((e) => !have.has(e.email.toLowerCase())).map((e) => ({ email: e.email, name: e.name || e.email.split("@")[0] }))]);
  }
  return skipped; // rules for work Moodle has no grades for yet
}
