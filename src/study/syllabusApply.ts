/** Saves the parts of a scanned syllabus the student approved. Nothing here runs without the review step. */
import { db, getKV, setKV, type PlannerItem } from "../db/db";
import { groupsOf, quotaKey, type QuotaRules } from "../grades/quota";
import { cleanScheme, fromSyllabus, modelKey, suggest } from "../grades/scheme";
import type { CourseMeta } from "../grades/calc";
import { schemeKey } from "./schemeKey";
import type { SyllabusState } from "../notes/syllabus";
import { kindOfPart, termOf, type PartKind, type SyllabusDraft, type Weight } from "./syllabusParse";

export { schemeKey };
export interface Scheme { weights: Weight[]; magen: boolean; minExam?: number }

export async function applySyllabus(courseId: string, d: SyllabusDraft, examTitle: (term: string) => string, now = Date.now(), { keep = false }: { /** What is already set stays; only gaps are filled (a classmate's pack). */ keep?: boolean } = {}): Promise<PartKind[]> {
  const skipped: PartKind[] = [];
  if (d.weights.length || d.magen || d.minExam !== undefined) {
    const old = await getKV<Scheme | null>(schemeKey(courseId), null);
    // Which parts to take: all that were found, or (keep) only those this course has no answer for.
    const mine = keep ? old : null;
    const weights = !mine?.weights.length ? d.weights : [], magen = d.magen && !mine, minExam = mine?.minExam === undefined ? d.minExam : undefined;
    const scheme = { weights: weights.length ? weights : old?.weights ?? [], magen: magen || !!old?.magen, minExam: minExam ?? old?.minExam } satisfies Scheme;
    const exam = weights.filter((w) => w.kind === "exam").sort((a, b) => b.pct - a.pct)[0];
    const calc = await getKV<{ manualWeight?: number; magen?: boolean; minExam?: number }>(`grades.calc.${courseId}`, {});
    const found = { ...(exam ? { manualWeight: exam.pct } : {}), ...(magen ? { magen: true } : {}), ...(minExam !== undefined ? { minExam } : {}) };
    // The calculator's untouched starting values (60%, no magen, no minimum) are not a choice.
    const untouched = (calc.manualWeight ?? 60) === 60 && !calc.magen && !calc.minExam;
    await setKV(`grades.calc.${courseId}`, keep && !untouched ? { ...found, ...calc } : { ...calc, ...found });
    // How the grade is counted. A classmate's pack fills it only when this course has none; typed grades always stay.
    const model = cleanScheme(await getKV<unknown>(modelKey(courseId), null));
    if (model ? !keep : scheme.weights.length > 0) {
      const base = model ?? suggest({ items: [], meta: (await getKV<Record<string, CourseMeta>>("grades.meta", {}))[courseId] });
      await setKV(modelKey(courseId), fromSyllabus({ weights: model ? weights : scheme.weights, magen: scheme.magen, minExam: scheme.minExam }, base));
    }
    await setKV(schemeKey(courseId), scheme); // last: the open calculator reloads when this changes
  }
  if (d.quotas.length) {
    const groups = groupsOf(await db.grades.where("courseId").equals(courseId).toArray());
    const rules = { ...(await getKV<QuotaRules>(quotaKey(courseId), {})) };
    for (const { kind, ...rule } of d.quotas) {
      const key = groups.find((g) => g.name && kindOfPart(g.name) === kind)?.key ?? (kind === "homework" ? "mod:assign" : kind === "quiz" ? "mod:quiz" : undefined);
      if (key) rules[key] = keep ? rules[key] ?? rule : { ...rules[key], ...rule }; else skipped.push(kind);
    }
    await setKV(quotaKey(courseId), rules);
  }
  if (d.topics.length || d.exams.length) {
    const key = `syllabus.${courseId}`, s = await getKV<SyllabusState>(key, { items: {}, custom: [] });
    const have = new Set(s.custom.map((c) => c.title));
    // A classmate's pack may list the units this course already has from Moodle.
    if (keep) for (const x of await db.sections.where("courseId").equals(courseId).toArray()) { have.add(x.name); for (const m of x.modules) have.add(m.name.trim()); }
    const at = (e: { date: string; time?: string }) => new Date(`${e.date}T${e.time ?? "09:00"}`).getTime();
    const next = d.exams.map(at).filter((x) => x > now).sort((a, b) => a - b)[0];
    await setKV(key, { ...s, custom: [...s.custom, ...d.topics.filter((x) => !have.has(x)).map((title) => ({ id: crypto.randomUUID(), title }))], ...(next && !(keep && s.examDate && s.examDate > now) ? { examDate: next, examAt: now } : {}), updatedAt: now });
    // A fixed id per sitting: scanning again moves the exam instead of adding another one.
    // What the student added to it (steps, notes, a reminder) stays.
    const mine = keep ? await db.plannerItems.filter((p) => p.kind === "exam" && p.courseId === courseId).toArray() : [];
    for (const e of d.exams) {
      if (mine.some((p) => p.id === `syl:${courseId}:${e.term}` || (!p.deleted && (termOf(p.title) === e.term || Math.abs(p.due * 1000 - at(e)) < 86400_000)))) continue;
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
