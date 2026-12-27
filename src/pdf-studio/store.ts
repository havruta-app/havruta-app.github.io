/**
 * Where a PDF being written on is kept. The file itself is an ordinary "My summaries" file (db.myFiles) with the marks in
 * it. Between two savings of the file the marks wait in a draft, so closing the tab loses nothing.
 * Draft = the marks; parts = the clean pages under them and pictures that were added. Both go once the file holds it all.
 */
import { db } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import type { Assets, Doc } from "./engine/model";
import { cleanDoc } from "./engine/model";

export interface Draft { id: string; doc: Doc; at: number; /** The file these marks belong to, as it was then. */ stamp: string; /** The file already holds them all. */ done?: boolean }
export interface Part { id: string; file: string; blob: Blob }
/** Tells one version of a file from another. */
export const stampOf = (f: Pick<MyFile, "size" | "lastModified">) => `${f.size}:${f.lastModified ?? 0}`;
const BASE = "base", partId = (file: string, name: string) => `${file}/${name}`;
const pdfBlob = (b: Uint8Array) => new Blob([b as BlobPart], { type: "application/pdf" });
export const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** Written once, when the first mark is made: the pages without marks. */
export async function keepBase(id: string, base: Uint8Array | null, assets: Assets) {
  await db.transaction("rw", db.pdfParts, async () => {
    await db.pdfParts.where("file").equals(id).delete();
    await db.pdfParts.bulkPut([...(base ? [{ id: partId(id, BASE), file: id, blob: pdfBlob(base) }] : []), ...Object.entries(assets).map(([a, b]) => ({ id: partId(id, a), file: id, blob: new Blob([b as BlobPart], { type: "image/jpeg" }) }))]);
  });
}
export const keepAsset = (id: string, a: string, bytes: Uint8Array) => db.pdfParts.put({ id: partId(id, a), file: id, blob: new Blob([bytes as BlobPart], { type: "image/jpeg" }) });
export const keepDraft = (id: string, doc: Doc, stamp: string) => db.pdfDrafts.put({ id, doc, stamp, at: Date.now() });
/** The file has everything. The pages stay until it is closed, for the next stroke. */
export const draftDone = (id: string, stamp: string) => db.transaction("rw", db.pdfDrafts, async () => { const d = await db.pdfDrafts.get(id); if (d) await db.pdfDrafts.put({ ...d, stamp, done: true }); });
export const dropDraft = (id: string) => db.transaction("rw", db.pdfDrafts, db.pdfParts, async () => { await db.pdfDrafts.delete(id); await db.pdfParts.where("file").equals(id).delete(); });

export interface Waiting { doc: Doc; base: Uint8Array | null; assets: Assets; stamp: string }
/** Marks that did not get into the file last time, with their pages. null: there are none. */
export async function waiting(id: string): Promise<Waiting | null> {
  const d = await db.pdfDrafts.get(id);
  if (!d) return null;
  const doc = cleanDoc(d.doc), parts = await db.pdfParts.where("file").equals(id).toArray(), assets: Assets = {};
  let base: Uint8Array | null = null;
  for (const p of parts) { const name = p.id.slice(id.length + 1), b = await bytesOf(p.blob); if (name === BASE) base = b; else assets[name] = b; }
  if (d.done || !doc || (!base && doc.pages.some((p) => p.src !== null))) { await dropDraft(id); return null; }
  return { doc, base, assets, stamp: d.stamp };
}
/** The clean pages are still there (another window may have cleared them). */
export const hasBase = async (id: string) => (await db.pdfParts.where(":id").equals(partId(id, BASE)).count()) > 0;
/** Files deleted meanwhile leave nothing behind, and neither do clean pages nobody needed for a day. */
export async function tidy(now = Date.now()) {
  const ids = new Set((await db.myFiles.toCollection().primaryKeys()) as string[]);
  for (const d of await db.pdfDrafts.toArray()) if (!ids.has(d.id) || (d.done && now - d.at > 86_400_000)) await dropDraft(d.id);
}
export { pdfBlob };
