/** What the notebook screens need to know about everything in them, without the texts of files or their contents. */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { db, type Course } from "../../db/db";
import type { Cover, Notebook } from "../../notes/books";
import { kindOfFile, type MyFile } from "../../notes/myFiles";
import type { Note } from "../../notes/notes";
import { bookOf, cleanFolder, foldersKv, GENERAL, parentOf, type Folders } from "../../notes/tree";

export type NoteRow = Pick<Note, "id" | "courseId" | "notebookId" | "title" | "body" | "folder" | "unit" | "tags" | "updatedAt" | "pinToCheatSheet" | "deleted">;
export type FileRow = Pick<MyFile, "id" | "courseId" | "notebookId" | "name" | "kind" | "dir" | "source" | "paper"> & { at: number; /** Changes with what is in it, also when a sync brought the change and `at` stayed. */ ver: string; /** In the cloud, and not on this device yet. */ far?: true };
export interface Book { id: string; title: string; /** Made by the student, not a course's own. */ extra: boolean; course?: Course; color?: string; cover: Cover; pinned: boolean; /** Given by the student to a notebook with no course. */ semester?: string; notes: NoteRow[]; files: FileRow[]; folders: string[]; /** Last changed. */ at: number }
export interface Shelf { books: Book[]; byId: Map<string, Book>; notes: NoteRow[]; kv: Folders }

export function useShelf(): Shelf | undefined {
  const { t } = useTranslation(), prefs = useCoursePrefs();
  const data = useLiveQuery(async () => {
    const notes: NoteRow[] = [], files: FileRow[] = [];
    const [courses, rows, kv] = await Promise.all([db.courses.toArray(), db.notebooks.toArray(), foldersKv(),
      db.notes.each((n) => { if (!n.deleted) notes.push({ id: n.id, courseId: n.courseId, notebookId: n.notebookId, title: n.title, body: n.body, folder: n.folder, unit: n.unit, tags: n.tags, updatedAt: n.updatedAt, pinToCheatSheet: n.pinToCheatSheet }); }),
      db.myFiles.each((f) => { files.push({ id: f.id, courseId: f.courseId, notebookId: f.notebookId, name: f.name, kind: f.kind, dir: f.dir, source: f.source, paper: f.paper, at: f.edited ?? f.addedAt, ver: `${f.size}.${f.lastModified ?? 0}` }); })]);
    const listed = await db.syncRows.where("d").equals("files").toArray(); // read here, before the import: only what is read by then is watched
    if (listed.length) {
      const have = new Set(files.map((f) => f.id)), { farFiles } = await import("../../sync/blobs");
      for (const f of await farFiles(db, listed)) if (!have.has(f.id)) files.push({ id: f.id, courseId: f.courseId, notebookId: f.notebookId, name: f.name, kind: kindOfFile(f.name, f.mime), dir: f.dir, source: "import", paper: f.paper, at: f.edited ?? f.addedAt, ver: `${f.size}.${f.mod ?? 0}`, far: true });
    }
    return { notes, files, courses, rows, kv };
  }, []);
  return useMemo(() => {
    if (!data) return undefined;
    const rows = new Map(data.rows.filter((b) => !b.deleted).map((b) => [b.id, b])), byCourse = new Map(data.courses.map((c) => [c.id, c])), byId = new Map<string, Book>();
    const make = (id: string, extra: boolean, course?: Course, row?: Notebook) => byId.set(id, { id, extra, course, title: row?.title || courseName(course, prefs) || t("notes.general"), color: row?.color, cover: row?.cover ?? "plain", pinned: !!row?.pinned, semester: row?.semester, notes: [], files: [], folders: [], at: row?.updatedAt ?? 0 });
    make(GENERAL, false, undefined, rows.get(GENERAL));
    for (const c of data.courses) if (!isHidden(c.id, prefs)) make(c.id, false, c, rows.get(c.id));
    for (const b of rows.values()) if (b.id.startsWith("nb-")) make(b.id, true, b.courseId ? byCourse.get(b.courseId) : undefined, b);
    for (const n of data.notes) { const b = byId.get(bookOf(n, rows)); if (b) { b.notes.push(n); b.at = Math.max(b.at, n.updatedAt); } }
    for (const f of data.files) { const b = byId.get(bookOf(f, rows)); if (b) { b.files.push(f); b.at = Math.max(b.at, f.at); } }
    for (const b of byId.values()) {
      const all = new Set<string>(); for (let p of [...(data.kv[b.id] ?? []).map(cleanFolder), ...b.notes.map((n) => cleanFolder(n.folder)), ...b.files.map((f) => cleanFolder(f.dir))]) while (p && !all.has(p)) { all.add(p); p = parentOf(p); }
      b.folders = [...all];
    }
    return { books: [...byId.values()], byId, notes: data.notes, kv: data.kv };
  }, [data, prefs, t]);
}
