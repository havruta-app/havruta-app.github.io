/**
 * The staff workspace of one course, kept on this device under kv "staff.ws.<courseId>".
 * It holds other people's grades, so it is device-local (never in cloud backups) and moves
 * between TAs only as a "team pack" file they choose to send (grades left out unless asked).
 * It is written encrypted with the vault key: without the student's code it can't be read, also not from the browser's files.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV } from "../db/db";
import { vault, type Sealed } from "../crypto/vault";
import { withTabLock } from "../sync/tabs";
import { isDemo } from "../demo/mode";
import type { Account, Assignment } from "../db/db";
import { parseMoodleGrade, type Grade, type Question, type Rubric, type Split, type StaffTask, type Sub, type Ta } from "./grading";
import type { SnippetSet } from "./snippets";
import type { RawSubmission } from "../moodle/client";

export type ItemType = "lecture" | "homework" | "exam" | "link" | "text";
export interface StaffItem { id: string; type: ItemType; title: string; body?: string; url?: string; due?: number; group?: boolean; questions?: Question[] }
export interface StaffSection { id: string; title: string; items: StaffItem[] }
export interface FeedMsg { id: string; by: string; text: string; at: number }

export interface Workspace {
  rubrics: Record<string, Rubric>;
  grades: Record<string, Record<number, Grade>>;
  splits: Record<string, Split>;
  tasks: StaffTask[];
  team: Ta[];
  me?: string;
  feed: FeedMsg[];
  last: Record<string, number>;
  sections: StaffSection[];
  /** Grading comments per assignment id, or "course" for all of them. */
  snippets?: Record<string, SnippetSet>;
  /** How many submissions were graded today: a number only. */
  graded?: { day: string; n: number };
  updatedAt: number;
}

export const emptyWorkspace = (): Workspace => ({ rubrics: {}, grades: {}, splits: {}, tasks: [], team: [], feed: [], last: {}, sections: [], updatedAt: 0 });
export const wsKey = (courseId: string) => `staff.ws.${courseId}`;
export const DEFAULT_RUBRIC: Rubric = { questions: [{ id: "q1", label: "1", max: 100 }], deductions: [] };

const isSealed = (v: unknown): v is Sealed => !!v && typeof v === "object" && "iv" in v && "ct" in v;
export async function readWs(courseId: string): Promise<Workspace> {
  const v = await getKV<Partial<Workspace> | Sealed>(wsKey(courseId), {});
  return { ...emptyWorkspace(), ...(isSealed(v) ? await vault.openJSON<Partial<Workspace>>(v) : v) };
}

/** Read-modify-write, one at a time (also between tabs), so two quick edits don't lose each other. */
export async function updateWs(courseId: string, fn: (w: Workspace) => Workspace | void) {
  if (!isDemo() && !vault.isUnlocked()) throw new Error("LOCKED"); // never write over what can't be read now
  await withTabLock(wsKey(courseId), async () => {
    const cur = await readWs(courseId), next = { ...(fn(cur) ?? cur), updatedAt: Date.now() };
    await setKV(wsKey(courseId), isDemo() ? next : await vault.sealJSON(next)); // the demo holds made-up names only
  }, { wait: true });
}

/** Workspaces from before they were encrypted. */
export async function sealOldWorkspaces() {
  if (isDemo() || !vault.isUnlocked()) return;
  for (const r of await db.kv.where("key").startsWith("staff.ws.").toArray()) if (!isSealed(r.value)) await updateWs(r.key.slice("staff.ws.".length), () => {});
}

export function useWorkspace(courseId: string): Workspace | undefined {
  return useLiveQuery(async () => readWs(courseId), [courseId]);
}

/* ---------- team pack ---------- */

export interface TeamPack { v: 1; kind: "havruta-staff-pack"; courseKey?: string; rubrics: Workspace["rubrics"]; splits: Workspace["splits"]; tasks: StaffTask[]; team: Ta[]; sections: StaffSection[]; feed: FeedMsg[]; grades?: Workspace["grades"] }

export function makePack(w: Workspace, courseKey: string | undefined, withGrades: boolean): TeamPack {
  return { v: 1, kind: "havruta-staff-pack", courseKey, rubrics: w.rubrics, splits: w.splits, tasks: w.tasks, team: w.team, sections: w.sections, feed: w.feed.slice(-200), ...(withGrades ? { grades: w.grades } : {}) };
}

const byId = <T extends { id: string }>(a: T[], b: T[]) => { const m = new Map(a.map((x) => [x.id, x])); for (const x of b) m.set(x.id, x); return [...m.values()]; };

/** Merges a pack: rubrics/splits/sections from the pack win, lists are unioned, grades merge by newest. */
export function mergePack(w: Workspace, p: TeamPack): Workspace {
  if (p?.kind !== "havruta-staff-pack" || p.v !== 1) throw new Error("NOT_A_PACK");
  const grades = { ...w.grades };
  for (const [a, byUser] of Object.entries(p.grades ?? {})) {
    const cur = { ...(grades[a] ?? {}) };
    for (const [u, g] of Object.entries(byUser)) if (!cur[+u] || (g.at ?? 0) > (cur[+u].at ?? 0)) cur[+u] = { ...g, staffNote: g.staffNote ?? cur[+u]?.staffNote };
    grades[a] = cur;
  }
  return {
    ...w,
    rubrics: { ...w.rubrics, ...(p.rubrics ?? {}) }, splits: { ...w.splits, ...(p.splits ?? {}) },
    tasks: byId(w.tasks, p.tasks ?? []), team: byId(w.team, p.team ?? []), sections: byId(w.sections, p.sections ?? []),
    feed: byId(w.feed, p.feed ?? []).sort((a, b) => a.at - b.at).slice(-500), grades,
  };
}

/* ---------- submissions ---------- */

/** Submissions of one assignment: Moodle for a real course (staff capabilities needed), samples in the demo. */
export async function loadSubs(account: Account | undefined, a: Assignment): Promise<{ subs: Sub[]; team: boolean }> {
  if (isDemo()) return demoSubs(a);
  if (!account) throw new Error("NO_ACCOUNT");
  const { clientFor } = await import("../moodle/sync");
  const c = await clientFor(account);
  const [people, raw, graded] = await Promise.all([
    c.assignParticipants(a.assignId),
    c.assignSubmissions([a.assignId]),
    // Grades already in Moodle (another TA's too). Not fatal: some sites restrict it.
    c.assignGrades([a.assignId]).catch(() => null),
  ]);
  const rows = raw.assignments[0]?.submissions ?? [];
  const byUser = new Map(rows.filter((s) => s.userid).map((s) => [s.userid, s]));
  const byGroup = new Map(rows.filter((s) => !s.userid && s.groupid).map((s) => [s.groupid!, s]));
  const team = byGroup.size > 0;
  const gradeOf = new Map((graded?.assignments[0]?.grades ?? []).map((g) => [g.userid, parseMoodleGrade(g.grade)]));
  const subs: Sub[] = people.map((p) => {
    // In a group assignment the work sits on the group's submission; a member's own row is usually empty.
    const own = byUser.get(p.id);
    const grp = p.groupid ? byGroup.get(p.groupid) : undefined;
    const s = grp && (!own || !hasContent(own) || own.status !== "submitted") ? grp : own ?? grp;
    const { text, files } = readSubmission(s, (u) => c.fileUrl(u));
    const status: Sub["status"] = s?.status === "submitted" || p.submitted ? "submitted" : s?.status === "draft" ? "draft" : "new";
    const at = s?.timemodified;
    return { userid: p.id, name: p.fullname, status, groupId: p.groupid || undefined, groupName: p.groupname || undefined, text, files, submittedAt: at ? at * 1000 : undefined, late: !!(a.duedate && at && at > a.duedate), moodleGrade: gradeOf.get(p.id) };
  });
  return { subs, team };
}

const hasContent = (s: RawSubmission) => !!s.plugins?.some((p) => p.editorfields?.some((e) => e.text?.trim()) || p.fileareas?.some((fa) => fa.files?.length));

/** Online text and attached files of a submission, from every plugin that has them. */
export function readSubmission(s: RawSubmission | undefined, fileUrl: (u: string) => string): { text?: string; files: { name: string; url: string }[] } {
  const text = s?.plugins?.find((x) => x.type === "onlinetext")?.editorfields?.find((e) => e.text?.trim())?.text;
  const seen = new Set<string>();
  const files = (s?.plugins ?? []).flatMap((p) => (p.fileareas ?? []).flatMap((fa) => fa.files ?? []))
    .filter((f) => f.fileurl && f.filename !== "." && !seen.has(f.fileurl) && seen.add(f.fileurl))
    .map((f) => ({ name: f.filename, url: fileUrl(f.fileurl) }));
  return { text: text || undefined, files };
}

/** When the list came without a student's files (some Moodle versions), ask for that one submission. */
export async function loadOneSubmission(account: Account, assignId: number, sub: Sub): Promise<{ text?: string; files: { name: string; url: string }[] }> {
  const { clientFor } = await import("../moodle/sync");
  const c = await clientFor(account);
  const r = await c.submissionFor(assignId, sub.userid, sub.groupId);
  const a = readSubmission(r.lastattempt?.teamsubmission, (u) => c.fileUrl(u));
  const b = readSubmission(r.lastattempt?.submission, (u) => c.fileUrl(u));
  return { text: a.text ?? b.text, files: [...a.files, ...b.files.filter((f) => !a.files.some((x) => x.url === f.url))] };
}

const htmlToCode = (h: string) => h.replace(/<\/p>|<br>/g, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/* Sample submissions for the demo: made-up names, typical first-year answers. */
async function demoSubs(a: Assignment): Promise<{ subs: Sub[]; team: boolean }> {
  const { demoFiles } = await import("./demoFiles");
  const he = typeof document === "undefined" || document.documentElement.lang !== "en";
  const names = !he ? ["Noa Levi", "Itai Cohen", "Maya Peretz", "Jonathan Azoulay", "Shira Mizrahi", "Omer Biton", "Tamar Avraham", "Daniel Friedman", "Roni Shapira", "Adam Golan", "Lia Rosen", "Uri Haddad"] : ["נועה לוי", "איתי כהן", "מאיה פרץ", "יונתן אזולאי", "שירה מזרחי", "עומר ביטון", "תמר אברהם", "דניאל פרידמן", "רוני שפירא", "אדם גולן", "ליה רוזן", "אורי חדד"];
  const answers = [
    "<p>שאלה 1:</p><pre>int sum(int a[], int n) {\n  int s = 0;\n  for (int i = 0; i <= n; i++) s += a[i];\n  return s;\n}</pre><p>שאלה 2: הסיבוכיות היא O(n log n) כי יש לולאה אחת.</p>",
    "<p>שאלה 1:</p><pre>int sum(int a[], int n) {\n  int s = 0;\n  for (int i = 0; i < n; i++) s += a[i];\n  return s;\n}</pre><p>שאלה 2: O(n), עוברים על המערך פעם אחת.</p>",
    "<p>שאלה 1:</p><pre>int sum(int a[], int n) {\n  if (n == 0) return a[0];\n  return a[n-1] + sum(a, n-1);\n}</pre><p>שאלה 2: O(n) רקורסיה בעומק n.</p>",
  ];
  const now = Date.now();
  const due = a.duedate ? a.duedate * 1000 : now;
  const subs: Sub[] = names.map((name, i) => {
    const group = i < 6 ? Math.floor(i / 2) + 1 : undefined;
    const status: Sub["status"] = i === 11 ? "new" : i === 10 ? "draft" : "submitted";
    return { userid: 100 + i, name, status, groupId: group, groupName: group ? (he ? `צוות ${group}` : `Team ${group}`) : undefined, text: status === "new" ? undefined : answers[i % 3], files: status === "submitted" ? demoFiles(i, 100 + i, htmlToCode(answers[i % 3]), he) : [], submittedAt: status === "submitted" ? due - (i === 4 || i === 8 ? -3_600_000 : 86_400_000) : undefined, late: i === 4 || i === 8,
      // Two students already graded in Moodle by another TA.
      moodleGrade: i === 6 ? 88 : i === 7 ? 72 : undefined };
  });
  return { subs, team: true };
}
