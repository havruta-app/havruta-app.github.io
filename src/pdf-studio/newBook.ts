/** Files that start here: an empty notebook, or a PDF chosen on this device. */
import { db } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import { diskSoon, runDisk } from "../notes/disk";
import { cleanFolder, filesIn, freeTitle, placeIn } from "../notes/tree";
import { bake } from "./bake";
import { A4, blankPage, type Look } from "./engine/model";
import { pdfBlob } from "./store";

const bare = (s: string) => s.replace(/\.pdf$/i, "");
const taken = async (book: string) => (await filesIn(book)).map((f) => bare(f.name));
/** Into the folder on the computer at once, when one is connected. It is not waited for long: the file is kept here anyway. */
export const onDisk = (id: string) => Promise.race([runDisk({ only: id, all: true }).catch(() => null), new Promise((ok) => setTimeout(ok, 4000))]);
/** A PDF with one empty page of the chosen paper, in a notebook and a folder of it. Returns its id. */
export async function newNotebook(book: string, title: string, look: Look, folder = ""): Promise<string> {
  const doc = { v: 1 as const, pages: [blankPage(A4[0], A4[1], look.tpl, look)] }, blob = pdfBlob(await bake({ base: null, doc, assets: {}, rasters: {} })), now = Date.now(), id = crypto.randomUUID(), dir = cleanFolder(folder);
  const rec: MyFile = { id, ...(await placeIn(book)), ...(dir ? { dir } : {}), name: `${freeTitle(bare(title.trim()).slice(0, 120) || "PDF", await taken(book))}.pdf`, mime: "application/pdf", kind: "pdf", paper: look.tpl, size: blob.size, blob, source: "import", addedAt: now, lastModified: now, edited: now };
  await db.myFiles.put(rec); await onDisk(id); diskSoon(id); return id;
}
/** A file from the device, kept among the course's summaries. */
export async function addPdf(courseId: string, file: File, extra: Partial<MyFile> = {}): Promise<MyFile> {
  const { toMyFile } = await import("../notes/importFiles"), rec = await toMyFile(file, courseId, { mime: "application/pdf", kind: "pdf", ...extra });
  await db.myFiles.put(rec); return rec;
}
