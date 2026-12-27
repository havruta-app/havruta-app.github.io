/** Gathers, on the device, what the study planner knows about each piece of work: how long it should take and how much it matters. */
import { db, getKV, type Course } from "../db/db";
import { loadHistograms } from "../campus/data";
import { campusOf } from "../campus/registry";
import { headline } from "../campus/staff";
import { courseCodeOf } from "../mail/codes";
import { cleanScheme, examWeight, modelKey } from "../grades/scheme";
import { quotaKey, quotaStatus, type QuotaRules } from "../grades/quota";
import { dayStart, loadDossier, validPeriod, addDays as isoAdd } from "../miluim/dossier";
import { readiness, topicsFrom, type SyllabusState } from "../notes/syllabus";
import { plannerDueId, type DueItem } from "../reminders";
import { examHours, guessHours, hourTaste, spent, stakes, workOf, type Finished, type Session, type Stakes, type Work } from "./learn";
import type { Busy } from "./plan";

const DAY = 86400_000, HAS_STATS = ["technion", "tau"];
export interface About { hours: number; from: number; weight: number; exam: boolean; /** Hours already studied in sessions planned for it. */ done: number }
export interface Known { about: Record<string, About>; taste: number[] | null; away: Busy[] }

/** A quiz typed in as an exam is still a quiz: two hours, not ten. */
export const kindOf = (d: DueItem): Work | null => { const k = workOf(d.kind.replace(/^personal-/, "")); return k === "exam" && /בוחן|בחנים|\bquiz/i.test(d.name) ? "quiz" : k; };

async function courseStakes(id: string, course: Course | undefined, now: number) {
  const [model, rules, syl, sections, grades, tasks] = await Promise.all([
    getKV<unknown>(modelKey(id), null), getKV<QuotaRules>(quotaKey(id), {}), getKV<SyllabusState | null>(`syllabus.${id}`, null),
    db.sections.where("courseId").equals(id).toArray(), db.grades.where("courseId").equals(id).toArray(), db.assignments.where("courseId").equals(id).toArray(),
  ]);
  const scheme = cleanScheme(model), of = (kind: string) => scheme?.components.filter((c) => c.kind === kind).reduce((n, c) => n + c.weight, 0) ?? 0;
  const topics = syl ? topicsFrom(sections, syl).filter((t) => !syl.items[t.key]?.hidden) : [], exam = topics.filter((t) => syl!.items[t.key]?.exam), asked = exam.length ? exam : topics;
  const marked = asked.some((t) => (syl!.items[t.key]?.status ?? "none") !== "none");
  let average: number | undefined;
  // Only for a course in the student's own list, and only from the file this site already publishes.
  const acc = course && (await db.accounts.get(course.accountId)), campus = acc ? campusOf(acc.institutionId) : null;
  if (course && campus && HAS_STATS.includes(campus)) average = headline(await loadHistograms(campus).catch(() => null), courseCodeOf(course))?.mean;
  const skip = quotaStatus(grades, tasks, rules, now / 1000).some((q) => q.canSkip > 0) || Object.values(rules).some((r) => (r.dropLowest ?? 0) > 0);
  const x = (work: Work): Stakes => ({
    average, weak: marked ? 1 - readiness(asked, syl!).pct / 100 : undefined, droppable: work === "homework" && skip,
    share: !scheme?.components.length ? (work === "exam" ? 0.6 : undefined) : work === "exam" ? examWeight(scheme) / 100 : of(work) / 100 / Math.max(1, work === "homework" ? tasks.length : 1),
  });
  return { x, exam: marked ? examHours(asked.map((t) => syl!.items[t.key] ?? {})) : null };
}

export async function gather(due: DueItem[], now = Date.now()): Promise<Known> {
  const since = now - 200 * DAY;
  const [raw, blocks, tasks, own, courses, dossier] = await Promise.all([
    db.studySessions.where("start").above(since).toArray(), db.studyBlocks.where("start").above(since).toArray(),
    db.assignments.where("duedate").between(since / 1000, now / 1000).toArray(), db.plannerItems.where("due").between(since / 1000, now / 1000).toArray(),
    db.courses.toArray(), loadDossier().catch(() => null),
  ]);
  const taskOf = new Map(blocks.map((b) => [b.id, b.taskId]));
  const sessions: Session[] = raw.map((s) => ({ start: s.start, minutes: s.minutes, courseId: s.courseId, taskId: s.blockId ? taskOf.get(s.blockId) : undefined }));
  const done: Finished[] = [
    ...tasks.map((a) => ({ id: a.id, courseId: a.courseId, work: "homework" as const, due: a.duedate * 1000 })),
    ...own.flatMap((p) => { const work = workOf(p.kind ?? "homework"); return work && !p.deleted ? [{ id: plannerDueId(p.id), courseId: p.courseId ?? "", work, due: p.due * 1000 }] : []; }),
  ];
  const history = spent(sessions, done), ids = [...new Set(due.map((d) => d.courseId).filter(Boolean))];
  const by = new Map(await Promise.all(ids.map(async (id) => [id, await courseStakes(id, courses.find((c) => c.id === id), now)] as const)));
  const about: Known["about"] = {};
  for (const d of due) {
    const work = kindOf(d), c = by.get(d.courseId); if (!work) continue;
    const g = guessHours(d.courseId, work, history);
    about[d.id] = { ...g, hours: work === "exam" && !g.from && c?.exam ? c.exam : g.hours, weight: stakes(c?.x(work) ?? {}), exam: work === "exam", done: sessions.reduce((n, s) => n + (s.taskId === d.id ? s.minutes / 60 : 0), 0) };
  }
  // Reserve-duty days are not study days.
  const away = (dossier?.periods ?? []).filter(validPeriod).map((p) => ({ start: dayStart(p.from).getTime(), end: dayStart(isoAdd(p.to, 1)).getTime() }));
  return { about, taste: hourTaste(sessions, now), away };
}
