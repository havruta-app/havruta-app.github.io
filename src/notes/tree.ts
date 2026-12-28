/**
 * The notebook as files and folders, across all courses: where a note lives, which note a [[link]] means, and moving,
 * renaming and copying. A folder is a path on the note itself ("Lectures/Week 1"), so it travels with the note to every
 * device; folders that are still empty are kept in kv `notes.folders`.
 */
import { db, getKV, setKV } from "../db/db";
import type { MyFile } from "./myFiles";
import { findByTitle, wikiLinks, type Note } from "./notes";
import { numbered } from "../util/numbered";

/** Notes that belong to no course. */
export const GENERAL = "general";
export const FOLDERS_KEY = "notes.folders";
/** Notes with words on the screen that are not saved yet: nothing else may replace their text now. */
export const typing = new Set<string>();

/** The notebook an item is in: an extra one, or its course's own (whose id is the course's). `live`: the notebooks there are now. */
export const bookOf = (x: { courseId: string; notebookId?: string }, live?: { has(id: string): boolean }) => (x.notebookId && (!live || live.has(x.notebookId)) ? x.notebookId : x.courseId);
type Where = Pick<Note, "id" | "courseId" | "notebookId">;
/** The address of a notebook, and of a note or a file in it. */
export const bookHref = (book: string, item?: string) => `#/notebooks/${encodeURIComponent(book)}${item ? `/${encodeURIComponent(item)}` : ""}`;
export const noteHref = (n: Where) => bookHref(bookOf(n), n.id);

/* ---------- links across courses ---------- */
type Linked = Pick<Note, "id" | "courseId" | "title" | "body" | "deleted">;
const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
/** The note a [[title]] means when it is written in `courseId`: one of the same course first, then general, then any other. */
export function resolveLink<T extends Pick<Linked, "courseId" | "title" | "deleted">>(notes: T[], courseId: string, title: string): T | undefined {
  return findByTitle(notes.filter((n) => n.courseId === courseId), title) ?? findByTitle(notes.filter((n) => n.courseId === GENERAL), title) ?? findByTitle(notes, title);
}
/** Every note whose links lead to this one. */
export function linksTo<T extends Linked>(notes: T[], target: Pick<Linked, "id" | "title" | "courseId">): T[] {
  const all = notes.map((n) => (n.id === target.id ? { ...n, title: target.title } : n));
  return notes.filter((n) => !n.deleted && n.id !== target.id && wikiLinks(n.body).some((l) => norm(l) === norm(target.title) && resolveLink(all, n.courseId, l)?.id === target.id));
}
/** After a note got a new name, the links to it follow. Returns how many notes were changed. */
export async function renameLinks(id: string, from: string, to: string): Promise<number> {
  if (norm(from) === norm(to) || !to.trim() || /[[\]\n]/.test(to) || to.trim().length > 80) return 0;
  return db.transaction("rw", db.notes, async () => {
    const all = await db.notes.toArray(), me = all.find((n) => n.id === id); if (!me) return 0;
    const hits = linksTo(all, { id, title: from, courseId: me.courseId }).filter((n) => !typing.has(n.id));
    for (const n of hits) await db.notes.update(n.id, { body: n.body.replace(/\[\[([^[\]\n]{1,80})\]\]/g, (x, l: string) => (norm(l) === norm(from) ? `[[${to.trim()}]]` : x)), updatedAt: Date.now() });
    return hits.length;
  });
}

/* ---------- folders ---------- */
/** A clean path: no empty steps, no "..", at most 6 deep. */
export const cleanFolder = (s: string | undefined) => (s ?? "").split("/").map((x) => x.replace(/[\u0000-\u001f\\]/g, " ").trim().slice(0, 60)).filter((x) => x && !/^\.+$/.test(x)).slice(0, 6).join("/");
export interface Branch<T> { name: string; path: string; folders: Branch<T>[]; notes: T[]; count: number }
/** Notes and empty folders of one course as a tree; folders by name, notes by the order given. */
export function buildTree<T extends Pick<Note, "folder">>(notes: T[], empty: string[] = [], lang = "he"): Branch<T> {
  const root: Branch<T> = { name: "", path: "", folders: [], notes: [], count: 0 };
  const at = (path: string) => { let b = root; for (const name of path ? path.split("/") : []) { let n = b.folders.find((f) => f.name === name); if (!n) { n = { name, path: b.path ? `${b.path}/${name}` : name, folders: [], notes: [], count: 0 }; b.folders.push(n); } b = n; } return b; };
  for (const p of empty) at(cleanFolder(p));
  for (const n of notes) at(cleanFolder(n.folder)).notes.push(n);
  const sum = (b: Branch<T>): number => { b.folders.sort((x, y) => x.name.localeCompare(y.name, lang, { numeric: true })); return (b.count = b.notes.length + b.folders.reduce((n, f) => n + sum(f), 0)); };
  sum(root);
  return root;
}
export type Folders = Record<string, string[]>;
/** The folders made by hand, by notebook. */
export const foldersKv = () => getKV<Folders>(FOLDERS_KEY, {});
export const inside = (path: string, folder: string) => !folder || path === folder || path.startsWith(`${folder}/`);
export const parentOf = (path: string) => path.split("/").slice(0, -1).join("/");
export const lastOf = (path: string) => path.split("/").pop()!;
export const joinPath = (...x: string[]) => x.filter(Boolean).join("/");
export async function addFolder(book: string, path: string) {
  const p = cleanFolder(path);
  await db.transaction("rw", db.kv, async () => { const f = await foldersKv(); if (p && !(f[book] ?? []).includes(p)) await setKV(FOLDERS_KEY, { ...f, [book]: [...(f[book] ?? []), p] }); });
  return p;
}
/** Where an item of a notebook is kept: an extra notebook lends its course to what is in it. */
export async function placeIn(book: string): Promise<{ courseId: string; notebookId?: string }> { const b = await db.notebooks.get(book); return b && !b.deleted && b.id.startsWith("nb-") ? { courseId: b.courseId ?? GENERAL, notebookId: b.id } : { courseId: book }; }
/** Everything in a notebook, from the notes or from the files. */
export async function inBook<T extends { courseId: string; notebookId?: string }>(table: { where(k: string): { equals(v: string): { toArray(): Promise<T[]> } } }, book: string): Promise<T[]> {
  const live = new Set((await db.notebooks.toArray()).filter((b) => !b.deleted).map((b) => b.id));
  return [...(await table.where("courseId").equals(book).toArray()), ...(live.has(book) ? await table.where("notebookId").equals(book).toArray() : [])].filter((x) => bookOf(x, live) === book);
}
export const notesIn = (book: string) => inBook<Note>(db.notes as never, book);
export const filesIn = (book: string) => inBook<MyFile>(db.myFiles as never, book);

/** Folders that were renamed or moved, so a folder on the computer or in the cloud can follow as one (notes/mirror.ts). `to: null`: taken away, what was in it went one level up. */
export interface Move { n: number; book: string; from: string; toBook: string; to: string | null }
export const MOVES_KEY = "cloud.notes.moves";
/** Renames or moves a folder with all it holds, also to another notebook. An empty `to` in the same notebook takes the folder away and leaves what is in it one level up. */
export async function moveFolder(book: string, from: string, to: string, toBook = book) {
  const gone = !to && toBook === book, goal = gone ? parentOf(from) : cleanFolder(to), turn = (p: string) => cleanFolder(joinPath(goal, p.slice(from.length).replace(/^\//, "")));
  if (toBook === book && (goal === from || (!gone && inside(goal, from)))) return;
  await db.transaction("rw", [db.notes, db.myFiles, db.kv, db.notebooks], async () => {
    const place = await placeIn(toBook), now = Date.now(), move = { courseId: place.courseId, notebookId: place.notebookId };
    for (const n of await notesIn(book)) if (!n.deleted && inside(cleanFolder(n.folder), from)) await db.notes.update(n.id, { ...move, folder: turn(cleanFolder(n.folder)) || undefined, updatedAt: now });
    for (const f of await filesIn(book)) if (f.source === "import" && inside(cleanFolder(f.dir), from)) await db.myFiles.update(f.id, { ...move, dir: turn(cleanFolder(f.dir)) || undefined });
    const f = await foldersKv(), had = f[book] ?? [], took = had.filter((p) => inside(p, from) && !(gone && p === from)).map(turn), next: Folders = { ...f, [book]: had.filter((p) => !inside(p, from)) };
    next[toBook] = [...new Set([...(next[toBook] ?? []), ...took, ...(gone ? [] : [goal])])].filter(Boolean);
    await setKV(FOLDERS_KEY, next);
    const log = await getKV<Move[]>(MOVES_KEY, []); await setKV(MOVES_KEY, [...log, { n: (log.at(-1)?.n ?? 0) + 1, book, from, toBook, to: gone ? null : goal }].slice(-300));
  });
}

/* ---------- files ---------- */
export async function createNote(x: { id?: string; courseId: string; notebookId?: string; title: string; body?: string; folder?: string; tags?: string[]; unit?: string }): Promise<Note> {
  const now = Date.now(), folder = cleanFolder(x.folder);
  const n: Note = { id: x.id ?? crypto.randomUUID(), courseId: x.courseId, ...(x.notebookId ? { notebookId: x.notebookId } : {}), title: x.title, body: x.body ?? "", tags: x.tags ?? [], ...(x.unit ? { unit: x.unit } : {}), ...(folder ? { folder } : {}), versions: [], createdAt: now, updatedAt: now };
  await db.notes.put(n);
  return n;
}
/** A free name next to the others: "Notes", then "Notes (2)". */
export function freeTitle(title: string, taken: string[]): string { const has = new Set(taken.map(norm)); return numbered(title, (t) => has.has(norm(t))); }
export async function duplicateNote(id: string): Promise<Note | null> {
  const n = await db.notes.get(id); if (!n) return null;
  const taken = (await notesIn(bookOf(n))).filter((x) => !x.deleted).map((x) => x.title);
  return createNote({ courseId: n.courseId, notebookId: n.notebookId, title: freeTitle(n.title, taken), body: n.body, folder: n.folder, tags: n.tags, unit: n.unit });
}
/** To a folder of a notebook. The text and the name are not touched, also while the note is being written. */
export async function moveNote(id: string, book: string, folder: string) { const p = await placeIn(book); return db.notes.update(id, { courseId: p.courseId, notebookId: p.notebookId, folder: cleanFolder(folder) || undefined, updatedAt: Date.now() }); }

export const MAX_NOTE_FILE = 1024 * 1024;
export const isNoteFile = (name: string) => /\.(md|markdown|txt)$/i.test(name) && !name.startsWith(".");
export const titleOfFile = (name: string) => name.replace(/\.(md|markdown|txt)$/i, "").trim() || "note";
/** A file as a note keeps it: the properties other apps put on top (`--- … ---`) aside, plain line ends. */
export function splitFile(text: string): { head: string; body: string; crlf: boolean } {
  const crlf = /\r\n/.test(text), plain = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n"), m = plain.match(/^---\n(?:[^\n]*\n)*?---(?:\n+|$)/);
  const head = m && /^---\n(?:[\w-]+:|---)/.test(plain) ? m[0] : "";
  return { head, body: plain.slice(head.length), crlf };
}
/** Opens .md and .txt files from the device as notes. Returns the notes made and the names that could not be read. */
export async function openFiles(files: File[], book: string, folder?: string): Promise<{ made: Note[]; bad: string[] }> {
  const made: Note[] = [], bad: string[] = [], place = await placeIn(book), taken = (await notesIn(book)).filter((x) => !x.deleted).map((x) => x.title);
  for (const f of files) {
    if (!isNoteFile(f.name) || f.size > MAX_NOTE_FILE) { bad.push(f.name); continue; }
    try { const text = await f.text(); if (text.includes("\u0000")) throw new Error("BINARY"); const title = freeTitle(titleOfFile(f.name), taken); taken.push(title); made.push(await createNote({ ...place, title, body: splitFile(text).body, folder })); } catch { bad.push(f.name); }
  }
  return { made, bad };
}

/* ---------- a safe file name ---------- */
/** A name every system accepts: no reserved characters or words, no dot at the ends. */
export function fileNameOf(title: string): string {
  const s = title.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80).trim();
  return !s ? "note" : /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? `_${s}` : s;
}
/** How this device can hand out a file: the phone's share sheet, or an ordinary download. */
export function mdFile(title: string, body: string): { file: File; share: boolean } {
  const base = fileNameOf(title), md = new File([body], `${base}.md`, { type: "text/markdown" }), txt = new File([body], `${base}.txt`, { type: "text/plain" });
  const can = (f: File) => { try { return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [f] }); } catch { return false; } };
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches; // on a computer a download is what people expect
  return touch && can(md) ? { file: md, share: true } : touch && can(txt) ? { file: txt, share: true } : { file: md, share: false };
}
/** Returns "shared", "saved" or "cancelled". */
export async function giveFile(title: string, body: string): Promise<"shared" | "saved" | "cancelled"> {
  const { file, share } = mdFile(title, body);
  if (share) try { await navigator.share({ files: [file], title }); return "shared"; } catch (e) { if ((e as DOMException).name === "AbortError") return "cancelled"; }
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "saved";
}
