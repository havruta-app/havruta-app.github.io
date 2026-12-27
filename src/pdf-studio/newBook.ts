/** Files that start here: an empty notebook, or a PDF chosen on this device. */
import { db } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import { freeTitle } from "../notes/tree";
import { bake } from "./bake";
import { A4, blankPage, type Template } from "./engine/model";
import { pdfBlob } from "./store";

const bare = (s: string) => s.replace(/\.pdf$/i, "");
const taken = async (courseId: string) => (await db.myFiles.where("courseId").equals(courseId).toArray()).map((f) => bare(f.name));
/** A PDF with one empty page of the chosen paper. Returns its id. */
export async function newNotebook(courseId: string, title: string, paper: Template): Promise<string> {
  const doc = { v: 1 as const, pages: [blankPage(A4[0], A4[1], paper)] }, blob = pdfBlob(await bake({ base: null, doc, assets: {}, rasters: {} })), now = Date.now(), id = crypto.randomUUID();
  const rec: MyFile = { id, courseId, name: `${freeTitle(bare(title.trim()).slice(0, 120) || "PDF", await taken(courseId))}.pdf`, mime: "application/pdf", kind: "pdf", size: blob.size, blob, source: "import", addedAt: now, lastModified: now, edited: now };
  await db.myFiles.put(rec); return id;
}
/** A file from the device, kept among the course's summaries. */
export async function addPdf(courseId: string, file: File, extra: Partial<MyFile> = {}): Promise<MyFile> {
  const { toMyFile } = await import("../notes/importFiles"), rec = await toMyFile(file, courseId, { mime: "application/pdf", kind: "pdf", ...extra });
  await db.myFiles.put(rec); return rec;
}
