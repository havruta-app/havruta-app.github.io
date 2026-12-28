/** Files from the device into a folder of a notebook: Markdown and text become notes, the rest stay the files they are. */
import { db } from "../db/db";
import { diskSoon } from "./disk";
import { supported } from "./myFiles";
import { cleanFolder, isNoteFile, openFiles, placeIn } from "./tree";

export async function addFiles(files: File[], book: string, folder: string): Promise<{ made: { kind: "note" | "file"; id: string }[]; bad: string[]; tooBig: string[] }> {
  const made: { kind: "note" | "file"; id: string }[] = [], tooBig: string[] = [], text = files.filter((f) => isNoteFile(f.name)), rest = files.filter((f) => !isNoteFile(f.name)), place = await placeIn(book), dir = cleanFolder(folder) || undefined;
  const notes = text.length ? await openFiles(text, book, dir) : { made: [], bad: [] }, bad = [...notes.bad, ...rest.filter((f) => !supported(f.name)).map((f) => f.name)];
  made.push(...notes.made.map((n) => ({ kind: "note" as const, id: n.id })));
  const { toMyFile, TooBig } = await import("./importFiles");
  for (const f of rest.filter((x) => supported(x.name))) try { const x = await toMyFile(f, place.courseId, { notebookId: place.notebookId, dir }); await db.myFiles.put(x); made.push({ kind: "file", id: x.id }); } catch (e) { (e instanceof TooBig ? tooBig : bad).push(f.name); }
  if (made.length) diskSoon("", 60); return { made, bad, tooBig };
}
