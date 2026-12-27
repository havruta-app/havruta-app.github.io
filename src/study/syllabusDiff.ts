/**
 * What a scanned syllabus would change in this course: new, an update to something that is there, or nothing at all.
 * Reading only. `applySyllabus` finds the same matches by the same functions, so the preview and the save agree.
 */
import { staffOf } from "../courses/staff";
import { matchStaff, missingDetails, type StaffDetail, type StaffPerson } from "../courses/staffMatch";
import { db, getKV, type Grade, type PlannerItem } from "../db/db";
import { cleanScheme, examWeight, fromSyllabus, modelKey, type CourseGradeScheme } from "../grades/scheme";
import { groupsOf, quotaKey, type QuotaRules } from "../grades/quota";
import type { SyllabusState } from "../notes/syllabus";
import { schemeKey } from "./schemeKey";
import { kindOfPart, termOf, topicKey, type ExamFound, type PartKind, type SyllabusDraft, type Weight } from "./syllabusParse";

export interface Scheme { weights: Weight[]; magen: boolean; minExam?: number; minHomework?: number }
export const booksKey = (courseId: string) => `course.books.${courseId}`;
export const linksKey = (courseId: string) => `course.links.${courseId}`;
/** One address, however it was copied: no "www.", no slash at the end, no #part. */
export const urlKey = (raw: string): string => { try { const u = new URL(raw); return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase(); } catch { return raw.trim().toLowerCase(); } };
export const bookKey = (s: string) => topicKey(s).replace(/\s+/g, "");
export const examAt = (e: { date: string; time?: string }) => new Date(`${e.date}T${e.time ?? "09:00"}`).getTime();
const dayOf = (sec: number) => new Date(sec * 1000).toLocaleDateString("en-CA");

/** Where a "hand in 9 of 11" rule lives in the grade calculator; undefined when Moodle has no such work yet. */
export const ruleKey = (groups: { key: string; name: string }[], kind: PartKind) =>
  groups.find((g) => g.name && kindOfPart(g.name) === kind)?.key ?? (kind === "homework" ? "mod:assign" : kind === "quiz" ? "mod:quiz" : undefined);

type ExamRow = Pick<PlannerItem, "id" | "title" | "due" | "allDay">;
export const examTerm = (p: ExamRow): ExamFound["term"] | null => (/^syl:.*:(a|b|c|mid)$/.exec(p.id)?.[1] as ExamFound["term"] | undefined) ?? (kindOfPart(p.title) === "midterm" ? "mid" : termOf(p.title));
/** The exam in the calendar this one is: the same sitting, else one on the same day that doesn't say another sitting. */
export const findExam = <T extends ExamRow>(rows: T[], e: ExamFound): T | undefined =>
  rows.find((p) => examTerm(p) === e.term) ?? rows.find((p) => dayOf(p.due) === e.date && examTerm(p) === null);

export interface Current {
  staff: StaffPerson[]; model: CourseGradeScheme | null; scheme: Scheme | null; rules: QuotaRules; groups: { key: string; name: string }[];
  topics: Set<string>; exams: ExamRow[]; /** Tests Moodle itself put in the calendar. */ events: { name: string; due: number }[]; links: Set<string>; books: Set<string>;
}
export async function readCurrent(courseId: string): Promise<Current> {
  const [staff, model, scheme, rules, grades, syl, sections, exams, events, links, books] = await Promise.all([
    staffOf(courseId), getKV<unknown>(modelKey(courseId), null), getKV<Scheme | null>(schemeKey(courseId), null), getKV<QuotaRules>(quotaKey(courseId), {}),
    db.grades.where("courseId").equals(courseId).toArray() as Promise<Grade[]>, getKV<SyllabusState | null>(`syllabus.${courseId}`, null), db.sections.where("courseId").equals(courseId).toArray(),
    db.plannerItems.where("courseId").equals(courseId).filter((p) => p.kind === "exam" && !p.deleted).toArray(), db.deadlines.where("courseId").equals(courseId).toArray(),
    getKV<{ url: string }[]>(linksKey(courseId), []), getKV<string[]>(booksKey(courseId), []),
  ]);
  const mods = sections.flatMap((s) => s.modules);
  return {
    staff, model: cleanScheme(model), scheme, rules, groups: groupsOf(grades),
    topics: new Set([...(syl?.custom.map((c) => c.title) ?? []), ...sections.map((s) => s.name), ...mods.map((m) => m.name)].map(topicKey)),
    exams, events: events.filter((e) => ["exam", "midterm", "quiz"].includes(kindOfPart(e.name) ?? "") || e.modulename === "quiz"),
    links: new Set([...links.map((l) => l.url), ...mods.flatMap((m) => [m.url ?? "", ...(m.modname === "url" ? (m.files ?? []).map((f) => f.fileurl) : [])])].filter(Boolean).map(urlKey)), books: new Set(books.map(bookKey)),
  };
}

export interface Change {
  state: "new" | "update" | "same";
  /** Left unticked: a doubt, or a date that already passed. */
  off?: boolean;
  /** What is there now (a weight, a rule, a date). */
  was?: { pct?: number; magen?: boolean; min?: number; required?: number; total?: number; dropLowest?: number; date?: string; time?: string };
  /** What a known person gains, and who that is here. */
  adds?: StaffDetail[]; who?: string; unsure?: boolean;
}
/** Keys: w0 weight, magen, min, minhw, q0 rule, e0 exam, t0 topic, s0 person, l0 link, b0 book. */
export interface Plan { items: Record<string, Change>; /** Grade parts of the course that the syllabus doesn't have, so saving its breakdown takes them out. */ gone: string[] }

export function planSyllabus(d: SyllabusDraft, cur: Current, now = Date.now()): Plan {
  const items: Record<string, Change> = {}, model = cur.model;
  const next = d.weights.length ? fromSyllabus({ weights: d.weights, magen: d.magen, minExam: d.minExam }, model ?? undefined) : null;
  let part = 0;
  d.weights.forEach((w, i) => {
    if (w.kind === "exam") {
      const was = model ? examWeight(model) : undefined;
      items[`w${i}`] = was === undefined ? { state: "new" } : was === w.pct ? { state: "same" } : { state: "update", was: { pct: was } };
      return;
    }
    const c = next!.components[part++], old = model?.components.find((x) => x.id === c?.id);
    items[`w${i}`] = !old || !c ? { state: "new" } : old.weight === c.weight && old.rule === c.rule ? { state: "same" } : { state: "update", was: { pct: old.weight, magen: old.rule === "protective" } };
  });
  const kept = new Set(next?.components.map((c) => c.id)), gone = next && model ? model.components.filter((c) => !kept.has(c.id)).map((c) => c.label || c.kind) : [];
  // The general rule is seen in the parts themselves when they are listed.
  if (d.magen) items.magen = { state: cur.scheme?.magen || model?.components.some((c) => c.rule === "protective") ? "same" : "new" };
  const min = model ? model.finalExam.minExamGrade : cur.scheme?.minExam;
  if (d.minExam !== undefined) items.min = min === undefined ? { state: "new" } : min === d.minExam ? { state: "same" } : { state: "update", was: { min } };
  if (d.minHomework !== undefined) items.minhw = cur.scheme?.minHomework === undefined ? { state: "new" } : cur.scheme.minHomework === d.minHomework ? { state: "same" } : { state: "update", was: { min: cur.scheme.minHomework } };
  d.quotas.forEach((q, i) => {
    const key = ruleKey(cur.groups, q.kind), old = key ? cur.rules[key] : undefined;
    const same = !!old && (["required", "total", "dropLowest"] as const).every((k) => q[k] === undefined || q[k] === old[k]);
    items[`q${i}`] = !old || !(old.required || old.dropLowest) ? { state: "new" } : same ? { state: "same" } : { state: "update", was: { required: old.required, total: old.total, dropLowest: old.dropLowest } };
  });
  d.exams.forEach((e, i) => {
    const at = examAt(e), old = findExam(cur.exams, e), past = at < now;
    if (!old) { items[`e${i}`] = cur.events.some((x) => dayOf(x.due) === e.date) ? { state: "same" } : { state: "new", ...(past ? { off: true } : {}) }; return; }
    const date = dayOf(old.due), time = old.allDay ? undefined : new Date(old.due * 1000).toTimeString().slice(0, 5);
    // A date set in the calendar (by the student, the timetable or a message) is newer than a syllabus: shown, but not ticked.
    items[`e${i}`] = date === e.date && (!e.time || e.time === time) ? { state: "same" } : { state: "update", was: { date, time }, ...(past || (date !== e.date && !old.id.startsWith("syl:")) ? { off: true } : {}) };
  });
  d.topics.forEach((x, i) => { items[`t${i}`] = { state: cur.topics.has(topicKey(x)) ? "same" : "new" }; });
  d.staff.forEach((p, i) => {
    const { at, unsure } = matchStaff(p, cur.staff);
    if (at < 0) { items[`s${i}`] = { state: "new", ...(unsure ? { off: true, unsure } : {}) }; return; }
    const adds = Object.keys(missingDetails(cur.staff[at], p)) as StaffDetail[];
    items[`s${i}`] = adds.length ? { state: "update", adds, who: cur.staff[at].name } : { state: "same" };
  });
  d.links.forEach((l, i) => { items[`l${i}`] = { state: cur.links.has(urlKey(l.url)) ? "same" : "new" }; });
  d.books.forEach((b, i) => { items[`b${i}`] = { state: cur.books.has(bookKey(b)) ? "same" : "new" }; });
  return { items, gone };
}
export { manualStaffKey } from "../courses/staff";

/** The draft to save, by what is ticked. The breakdown is saved as a whole, so a part the student left as it was goes in with its present value. */
export function chosenOf(d: SyllabusDraft, plan: Plan, on: (key: string) => boolean): SyllabusDraft {
  const st = (k: string) => plan.items[k]?.state, live = (k: string) => st(k) !== "same" && on(k), pick = <T,>(p: string, list: T[]) => list.filter((_, i) => live(`${p}${i}`));
  const weights = !d.weights.some((_, i) => live(`w${i}`)) ? [] : d.weights.flatMap((w, i): Weight[] => {
    const c = plan.items[`w${i}`];
    return live(`w${i}`) || c?.state === "same" ? [w] : c?.was?.pct !== undefined ? [{ ...w, pct: c.was.pct, ...(c.was.magen === undefined ? {} : { magen: c.was.magen }) }] : [];
  });
  return {
    weights, magen: d.magen && (st("magen") === "same" ? weights.length > 0 : on("magen")), ...(d.minExam !== undefined && live("min") ? { minExam: d.minExam } : {}), ...(d.minHomework !== undefined && live("minhw") ? { minHomework: d.minHomework } : {}),
    quotas: pick("q", d.quotas), exams: pick("e", d.exams), topics: pick("t", d.topics), staff: pick("s", d.staff), links: pick("l", d.links), books: pick("b", d.books),
  };
}
