/** Saves the parts of a scanned syllabus the student approved. Nothing here runs without the review step. */
import { db, getKV, setKV, type PlannerItem } from "../db/db";
import { groupsOf, quotaKey, type QuotaRules } from "../grades/quota";
import { joinStaff, matchStaff, missingDetails, type StaffPerson } from "../courses/staffMatch";
import { cleanLinks } from "../share/payload";
import { bookKey, booksKey, examAt, findExam, linksKey, manualStaffKey, ruleKey, urlKey, type Scheme } from "./syllabusDiff";
import { cleanScheme, fromSyllabus, modelKey, suggest } from "../grades/scheme";
import type { CourseMeta } from "../grades/calc";
import { schemeKey } from "./schemeKey";
import type { SyllabusState } from "../notes/syllabus";
import { termOf, topicKey, type PartKind, type SyllabusDraft } from "./syllabusParse";

export { schemeKey };
export type { Scheme };

export async function applySyllabus(courseId: string, d: SyllabusDraft, examTitle: (term: string) => string, now = Date.now(), { keep = false }: { /** What is already set stays; only gaps are filled (a classmate's pack). */ keep?: boolean } = {}): Promise<PartKind[]> {
  const skipped: PartKind[] = [];
  if (d.weights.length || d.magen || d.minExam !== undefined || d.minHomework !== undefined) {
    const old = await getKV<Scheme | null>(schemeKey(courseId), null);
    // Which parts to take: all that were found, or (keep) only those this course has no answer for.
    const mine = keep ? old : null;
    const weights = !mine?.weights.length ? d.weights : [], magen = d.magen && !mine, minExam = mine?.minExam === undefined ? d.minExam : undefined;
    const scheme = { weights: weights.length ? weights : old?.weights ?? [], magen: magen || !!old?.magen, minExam: minExam ?? old?.minExam, ...(d.minHomework ?? old?.minHomework ? { minHomework: mine?.minHomework ?? d.minHomework ?? old?.minHomework } : {}) } satisfies Scheme;
    const exam = weights.filter((w) => w.kind === "exam").sort((a, b) => b.pct - a.pct)[0];
    const calc = await getKV<{ manualWeight?: number; magen?: boolean; minExam?: number }>(`grades.calc.${courseId}`, {});
    const found = { ...(exam ? { manualWeight: exam.pct } : {}), ...(magen ? { magen: true } : {}), ...(minExam !== undefined ? { minExam } : {}) };
    // The calculator's untouched starting values (60%, no magen, no minimum) are not a choice.
    const untouched = (calc.manualWeight ?? 60) === 60 && !calc.magen && !calc.minExam;
    await setKV(`grades.calc.${courseId}`, keep && !untouched ? { ...found, ...calc } : { ...calc, ...found });
    // How the grade is counted. A classmate's pack fills it only when this course has none; typed grades always stay.
    const model = cleanScheme(await getKV<unknown>(modelKey(courseId), null));
    if (model ? !keep && (weights.length > 0 || magen || minExam !== undefined) : scheme.weights.length > 0) {
      const base = model ?? suggest({ items: [], meta: (await getKV<Record<string, CourseMeta>>("grades.meta", {}))[courseId] });
      await setKV(modelKey(courseId), fromSyllabus({ weights: model ? weights : scheme.weights, magen: scheme.magen, minExam: scheme.minExam }, base));
    }
    await setKV(schemeKey(courseId), scheme); // last: the open calculator reloads when this changes
  }
  if (d.quotas.length) {
    const groups = groupsOf(await db.grades.where("courseId").equals(courseId).toArray());
    const rules = { ...(await getKV<QuotaRules>(quotaKey(courseId), {})) };
    for (const { kind, ...rule } of d.quotas) {
      const key = ruleKey(groups, kind);
      if (key) rules[key] = keep ? rules[key] ?? rule : { ...rules[key], ...rule }; else skipped.push(kind);
    }
    await setKV(quotaKey(courseId), rules);
  }
  if (d.topics.length || d.exams.length) {
    const key = `syllabus.${courseId}`, s = await getKV<SyllabusState>(key, { items: {}, custom: [] });
    const have = new Set(s.custom.map((c) => topicKey(c.title)));
    // The syllabus may list the units this course already has from Moodle.
    for (const x of await db.sections.where("courseId").equals(courseId).toArray()) { have.add(topicKey(x.name)); for (const m of x.modules) have.add(topicKey(m.name)); }
    const at = examAt, next = d.exams.filter((e) => e.term !== "mid").map(at).filter((x) => x > now).sort((a, b) => a - b)[0];
    await setKV(key, { ...s, custom: [...s.custom, ...d.topics.filter((x) => !have.has(topicKey(x))).map((title) => ({ id: crypto.randomUUID(), title }))], ...(next && !(keep && s.examDate && s.examDate > now) ? { examDate: next, examAt: now } : {}), updatedAt: now });
    // A fixed id per sitting: scanning again moves the exam instead of adding another one.
    // What the student added to it (steps, notes, a reminder) stays.
    const all = await db.plannerItems.filter((p) => p.kind === "exam" && p.courseId === courseId).toArray(), mine = keep ? all : [];
    for (const e of d.exams) {
      if (mine.some((p) => p.id === `syl:${courseId}:${e.term}` || (!p.deleted && (termOf(p.title) === e.term || Math.abs(p.due * 1000 - at(e)) < 86400_000)))) continue;
      // An exam that is already in the calendar moves; it doesn't get a twin.
      const own = `syl:${courseId}:${e.term}`, old = (keep ? undefined : findExam(all.filter((p) => !p.deleted), e)) ?? all.find((p) => p.id === own), id = old?.id ?? own, due = Math.floor(at(e) / 1000);
      await db.plannerItems.put({
        kind: "exam", checklist: [], status: "todo", ...old, ...(old?.endAt ? { endAt: due + (old.endAt - old.due) } : {}),
        id, title: old?.title ?? examTitle(e.term), courseId, due, allDay: !e.time, deleted: undefined, updatedAt: now,
      } as PlannerItem);
    }
  }
  if (d.staff.length) await db.transaction("rw", db.kv, async () => {
    const key = manualStaffKey(courseId), manual = await getKV<StaffPerson[]>(key, []), moodle = await getKV<StaffPerson[]>(`staff.contacts.${courseId}`, []);
    const add: StaffPerson[] = [];
    for (const p of d.staff) {
      // Someone Moodle shows: only what Moodle doesn't say is kept, under Moodle's spelling of the name, and it is joined when shown.
      const { at: i } = matchStaff(p, joinStaff(moodle, manual)), known = i >= 0 ? joinStaff(moodle, manual)[i] : null;
      if (!known) { add.push(p); continue; }
      const more = missingDetails(known, p);
      if (Object.keys(more).length) add.push({ name: known.name, ...more });
    }
    // `email` is always there: older versions of the app read it without asking.
    await setKV(key, joinStaff(manual, add).slice(0, 40).map((x) => ({ ...x, email: x.email ?? "" })));
  });
  if (d.links.length) await db.transaction("rw", db.kv, async () => {
    const old = await getKV<{ title: string; url: string }[]>(linksKey(courseId), []), have = new Set(old.map((l) => urlKey(l.url)));
    await setKV(linksKey(courseId), cleanLinks([...old, ...d.links.filter((l) => !have.has(urlKey(l.url)))]));
  });
  if (d.books.length) await db.transaction("rw", db.kv, async () => {
    const old = await getKV<string[]>(booksKey(courseId), []), have = new Set(old.map(bookKey));
    await setKV(booksKey(courseId), [...old, ...d.books.filter((b) => !have.has(bookKey(b)))].slice(0, 30));
  });
  return skipped; // rules for work Moodle has no grades for yet
}
