/** The bytes of a course file, by whichever way this account's files come (bulkDownload.ts): directly, the extension or the proxy. */
import { loadFile } from "../components/Materials";
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { loaderFor } from "../moodle/fileDownload";
import { clientFor, proxyUrl } from "../moodle/sync";

export async function pdfBytes(courseId: string, url: string, name: string): Promise<Blob> {
  const good = (b: Uint8Array) => { if (!String.fromCharCode(...b.subarray(0, 1024)).includes("%PDF")) throw new Error("NOT_PDF"); return new Blob([b as BlobPart], { type: "application/pdf" }); };
  if (isDemo()) return loadFile(courseId, { fileurl: url });
  try { return good(new Uint8Array(await (await loadFile(courseId, { fileurl: url })).arrayBuffer())); }
  catch (e) {
    const course = await db.courses.get(courseId), acc = course && (await db.accounts.get(course.accountId)); if (!acc) throw e;
    return good(await (await loaderFor(acc, await clientFor(acc), await proxyUrl()))({ url, name, section: "", sectionId: "", folder: "", kind: "other" }, AbortSignal.timeout(90_000)));
  }
}
