/**
 * Sends the marked files to the student as Moodle feedback files, together with the grade. The PDF is made in memory
 * and goes straight to Moodle: nothing is saved on this computer.
 * Moodle replaces the whole list of feedback files on every save, so the files that are already there are read first
 * and sent again. When that can't be done, nothing is sent at all.
 */
import { createContext } from "react";
import type { Account, Course } from "../db/db";
import type { MoodleClient, SubmissionStatus } from "../moodle/client";
import { getDoc, makers, markSaved, type Pages } from "./annotate";
import { gradedName } from "./gradedName";

/** For the marking bar: is this student's marked file going to Moodle with the grade? */
export const AttachContext = createContext<{ on: boolean; toggle: () => void } | null>(null);

export class AttachError extends Error { constructor(readonly code: "open" | "read" | "group" | "off" | "upload", detail = "") { super(detail || code); } }

/** Names that don't collide: two files called hw.pdf in different folders become hw_graded.pdf and hw_graded_2.pdf. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => { let out = n; for (let i = 2; used.has(out); i++) out = n.replace(/(\.[a-z0-9]+)?$/i, `_${i}$1`); used.add(out); return out; });
}
export async function makeMarked(keys: string[]): Promise<{ key: string; pages: Pages; file: File }[]> {
  for (const k of keys) if (!makers.has(k)) throw new AttachError("open", k.slice(k.lastIndexOf("/") + 1));
  const names = uniqueNames(keys.map((k) => gradedName(makers.get(k)!.name))), out: { key: string; pages: Pages; file: File }[] = [];
  for (const [i, key] of keys.entries()) {
    const pages = getDoc(key).pages, { bytes } = await makers.get(key)!.make(pages);
    out.push({ key, pages, file: new File([bytes as BlobPart], names[i], { type: "application/pdf" }) });
  }
  return out;
}

/** What the assignment allows, as set in Moodle. undefined: Moodle did not say. */
export interface AssignRules { /** "Feedback files" is on. */ files?: boolean; /** The highest grade it takes, or that it is graded by a scale of words. */ max?: number | "scale" }
const allowed = new Map<string, Promise<AssignRules>>();
export function assignRules(account: Account, course: Course, assignId: number): Promise<AssignRules> {
  const key = `${account.id}:${assignId}`;
  if (!allowed.has(key)) allowed.set(key, (async () => {
    const { clientFor } = await import("../moodle/sync");
    const r = await (await clientFor(account)).assignments([course.moodleId]);
    const a = r.courses.flatMap((c) => c.assignments).find((x) => x.id === assignId), g = Number(a?.grade);
    return { files: readAllowed(a?.configs), max: g > 0 ? g : g < 0 ? "scale" as const : undefined };
  })().catch(() => { allowed.delete(key); return {}; }));
  return allowed.get(key)!;
}
export function readAllowed(configs?: { plugin: string; subtype: string; name: string; value: string }[]): boolean | undefined {
  if (!configs?.length) return undefined;
  const c = configs.find((x) => x.subtype === "assignfeedback" && x.plugin === "file" && x.name === "enabled");
  return c ? c.value === "1" : undefined;
}

type Existing = { filename: string; fileurl: string; filepath?: string };
export const feedbackFiles = (s: SubmissionStatus): Existing[] => (s.feedback?.plugins ?? []).filter((p) => p.type === "file").flatMap((p) => p.fileareas ?? []).filter((a) => !a.area || a.area === "feedback_files").flatMap((a) => a.files ?? []);

type Client = Pick<MoodleClient, "submissionFor" | "file" | "uploadDraft">;
/** Puts the new files in a draft area with the feedback files already there, and returns its id for saveGrade. */
export async function draftWith(c: Client, o: { assignId: number; userid: number; groupid?: number; members?: number[] }, files: File[]): Promise<number> {
  const mine = new Set(files.map((f) => f.name));
  let there: Existing[];
  try {
    there = feedbackFiles(await c.submissionFor(o.assignId, o.userid, o.groupid));
    // One save for a whole group gives everyone the same list, so a file that only one of them has would be lost.
    const names = new Set(there.map((f) => f.filename));
    for (const u of o.members ?? []) if (u !== o.userid && feedbackFiles(await c.submissionFor(o.assignId, u, o.groupid)).some((f) => !names.has(f.filename) && !mine.has(f.filename))) throw new AttachError("group");
  } catch (e) { throw e instanceof AttachError ? e : new AttachError("read", (e as Error).message); }
  const old: File[] = [];
  try {
    for (const f of there) if (!mine.has(f.filename)) { const b = await c.file(f.fileurl); old.push(new File([b], f.filename, { type: b.type })); }
  } catch (e) { throw new AttachError("read", (e as Error).message); }
  let id = 0;
  try { for (const f of [...old, ...files]) id = await c.uploadDraft(f, id); } catch (e) { throw new AttachError("upload", (e as Error).message); }
  return id;
}
/** Did they arrive? Some sites accept the save and leave the files out. null: could not check. */
export async function arrived(c: Client, o: { assignId: number; userid: number; groupid?: number }, files: File[]): Promise<boolean | null> {
  try { const now = new Set(feedbackFiles(await c.submissionFor(o.assignId, o.userid, o.groupid)).map((f) => f.filename)); return files.every((f) => now.has(f.name)); } catch { return null; }
}
export const sent = (list: { key: string; pages: Pages }[]) => { for (const x of list) if (getDoc(x.key).pages === x.pages) markSaved(x.key); };
