/**
 * Notebooks. Every course has one of its own, whose id is the course's, and so do the general notes; it needs no row here
 * until its name, color or cover is changed. The student makes as many more as they like, with a course or without.
 *
 * What is inside is not copied anywhere: a note stays in `notes` and a file in `myFiles`, with the notebook (`notebookId`)
 * and the folder (a path) on it. So links, cards, search, backups and older versions of the app keep working on the same rows.
 */
import { db } from "../db/db";
import { diskSoon } from "./disk";
import { numbered } from "../util/numbered";
import type { MyFile } from "./myFiles";
import { addFolder, bookOf, cleanFolder, filesIn, foldersKv, GENERAL, inside, joinPath, lastOf, moveFolder, moveNote, notesIn, parentOf, placeIn } from "./tree";

export const COVERS = ["plain", "band", "grid", "dots"] as const;
export type Cover = (typeof COVERS)[number];
export interface Notebook { id: string; title: string; courseId?: string; color?: string; cover?: Cover; pinned?: boolean; /** For one with no course: "2026A". */ semester?: string; createdAt: number; updatedAt: number; deleted?: boolean }

/** The id of a course's own notebook is the course's; a row with such an id only holds what was changed in it. */
export const isExtra = (b: Pick<Notebook, "id" | "courseId">) => b.id.startsWith("nb-");
export const newBookId = () => `nb-${crypto.randomUUID()}`;
export async function createBook(x: { title: string; courseId?: string; color?: string; cover?: Cover; id?: string }): Promise<Notebook> {
  const now = Date.now(), b: Notebook = { id: x.id ?? newBookId(), title: x.title.trim().slice(0, 80), ...(x.courseId && x.courseId !== GENERAL ? { courseId: x.courseId } : {}), ...(x.color ? { color: x.color } : {}), ...(x.cover ? { cover: x.cover } : {}), createdAt: now, updatedAt: now };
  await db.notebooks.put(b); diskSoon("", 60); return b;
}
/** Changes a notebook. For one that has no row yet (a course's own) the row is made. */
export async function patchBook(id: string, p: Partial<Pick<Notebook, "title" | "color" | "cover" | "pinned" | "semester">>) {
  const now = Date.now(), b = (await db.notebooks.get(id)) ?? { id, title: "", createdAt: now, updatedAt: now };
  await db.notebooks.put({ ...b, ...p, updatedAt: now }); if (p.title !== undefined) diskSoon("", 60);
}
/** Gives an extra notebook to a course, or to none. What is in it goes along. */
export async function linkBook(id: string, courseId: string | undefined) {
  await db.transaction("rw", db.notebooks, db.notes, db.myFiles, async () => {
    const now = Date.now(), goal = courseId && courseId !== GENERAL ? courseId : undefined;
    await db.notebooks.update(id, { courseId: goal, updatedAt: now });
    await db.notes.where("notebookId").equals(id).modify({ courseId: goal ?? GENERAL, updatedAt: now });
    await db.myFiles.where("notebookId").equals(id).modify({ courseId: goal ?? GENERAL });
  });
}
/** Takes an extra notebook away. `keep`: what is in it goes to a folder of the general notebook. In the cloud its files go to the trash; in a folder on the computer they stay. */
export async function removeBook(id: string, title: string, keep: boolean) {
  if (keep) { const name = await freeFolder(GENERAL, cleanFolder(title.replace(/\//g, "-")) || "Notebook"); await moveFolder(id, "", name, GENERAL); }
  const now = Date.now();
  await db.transaction("rw", db.notebooks, db.notes, db.myFiles, async () => {
    if (!keep) { await db.notes.where("notebookId").equals(id).modify({ deleted: true, updatedAt: now }); await db.myFiles.where("notebookId").equals(id).delete(); }
    await db.notebooks.update(id, { deleted: true, updatedAt: now });
  });
  diskSoon("", 60);
}

/* ---------- arranging ---------- */
/** All folders of a notebook, with those on the way to an item. */
export async function folderPaths(book: string): Promise<string[]> {
  const all = [...((await foldersKv())[book] ?? []), ...(await notesIn(book)).filter((n) => !n.deleted).map((n) => cleanFolder(n.folder)), ...(await filesIn(book)).map((f) => cleanFolder(f.dir))], out = new Set<string>();
  for (let p of all) while (p) { out.add(p); p = parentOf(p); }
  return [...out].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
/** The path, or the first with a number after it that is not taken: "Week 1 (2)". */
export async function freeFolder(book: string, path: string): Promise<string> {
  const has = new Set((await folderPaths(book)).map((p) => p.toLowerCase())); return joinPath(parentOf(path), numbered(lastOf(path), (n) => has.has(joinPath(parentOf(path), n).toLowerCase())));
}
export type Thing = { kind: "note" | "file"; id: string; book: string; folder: string } | { kind: "folder"; book: string; path: string };
/** May this be dropped there? Not where it is already, and a folder not into itself or anything under it. */
export function canDrop(x: Thing, book: string, folder: string): boolean {
  if (x.kind !== "folder") return x.book !== book || x.folder !== folder;
  return x.book !== book || (parentOf(x.path) !== folder && !inside(folder, x.path) && depth(folder) < 6);
}
const depth = (p: string) => (p ? p.split("/").length : 0);
/** Files that mirror a folder linked for reading only stay where that folder has them. */
export class Linked extends Error { constructor() { super("LINKED"); } }
/** Returns where it is now: for a folder its new path, which may have got a number. null: nothing moved. */
export async function moveThing(x: Thing, book: string, folder: string): Promise<string | null> {
  if (!canDrop(x, book, folder)) return null;
  let at = folder;
  if (x.kind === "folder") {
    const all = await filesIn(x.book); if (all.some((f) => f.source === "folder" && inside(cleanFolder(f.dir), x.path))) throw new Linked();
    // Deeper than folders go: say so instead of folding levels together.
    if (Math.max(...(await folderPaths(x.book)).filter((p) => inside(p, x.path)).map((p) => depth(p) - depth(x.path) + 1), 1) + depth(folder) > 6) throw new Error("DEEP");
    at = await freeFolder(book, joinPath(folder, lastOf(x.path))); await moveFolder(x.book, x.path, at, book);
  } else if (x.kind === "note") await moveNote(x.id, book, folder);
  else if (x.kind === "file") {
    const f = await db.myFiles.get(x.id); if (!f) return null; if (f.source === "folder") throw new Linked();
    const p = await placeIn(book); await db.myFiles.update(x.id, { courseId: p.courseId, notebookId: p.notebookId, dir: cleanFolder(folder) || undefined });
  }
  diskSoon("", 60); return at;
}
export async function newFolder(book: string, parent: string, name: string): Promise<string> { const p = await addFolder(book, await freeFolder(book, cleanFolder(joinPath(parent, name.replace(/\//g, "-"))))); diskSoon("", 60); return p; }
export async function renameFolder(book: string, path: string, name: string): Promise<string> {
  const goal = cleanFolder(joinPath(parentOf(path), name.replace(/\//g, "-"))); if (!goal || goal === path) return path;
  if ((await filesIn(book)).some((f) => f.source === "folder" && inside(cleanFolder(f.dir), path))) throw new Linked();
  const to = goal.toLowerCase() === path.toLowerCase() ? goal : await freeFolder(book, goal); await moveFolder(book, path, to); diskSoon("", 60); return to;
}
export async function dissolveFolder(book: string, path: string) { await moveFolder(book, path, ""); diskSoon("", 60); }
/** A new name for a file; its ending stays. */
export async function renameFile(f: Pick<MyFile, "id" | "name">, name: string) { const ext = f.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "", x = name.trim().replace(/[\\/\u0000-\u001f]/g, "-").slice(0, 120); if (x) { await db.myFiles.update(f.id, { name: x.toLowerCase().endsWith(ext.toLowerCase()) ? x : `${x}${ext}` }); diskSoon("", 60); } }
/** Where an item is now, for an address that names an older place. */
export async function whereIs(id: string): Promise<{ kind: "note" | "file"; book: string } | null> {
  const live = new Set((await db.notebooks.toArray()).filter((b) => !b.deleted).map((b) => b.id)), n = await db.notes.get(id); if (n && !n.deleted) return { kind: "note", book: bookOf(n, live) };
  const f = await db.myFiles.get(id); return f ? { kind: "file", book: bookOf(f, live) } : null;
}
