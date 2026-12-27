/**
 * Saving one course file. The bytes come the same way as for the ZIP (bulkDownload.ts): directly, through the Havruta
 * extension when the site blocks other pages, or through the personal proxy. Only when none of them works does the
 * browser get the address itself, in a tab of its own, so whatever Moodle answers is seen and nothing fails in silence.
 */
import type { Account } from "../db/db";
import { SubmissionError, normalizeFileUrl, MAX_FILE } from "../staff/submissionLoader";
import { moodleLoader, safePart, type BulkFile } from "./bulkDownload";
import type { MoodleClient } from "./client";
import { withDownload } from "./fileLinks";

export interface OneFile { fileurl: string; filename: string; size?: number }
export type Load = (f: BulkFile, signal: AbortSignal, onBytes?: (got: number) => void) => Promise<Uint8Array>;

/** The way this account's files are fetched; the ZIP and a single file share it. */
export async function loaderFor(acc: Pick<Account, "authMode" | "siteUrl">, client: MoodleClient, proxyUrl?: string): Promise<Load> {
  return acc.authMode ? (await import("./sessionAdapter")).sessionLoader(client) : moodleLoader(client, { siteUrl: acc.siteUrl, proxyUrl });
}
/** An address the browser itself can download. With a token it must be the web service's: the plain one needs Moodle's cookies. */
export const downloadAddress = (acc: Pick<Account, "authMode">, client: Pick<MoodleClient, "fileUrl">, url: string) =>
  withDownload(client.fileUrl(acc.authMode ? url : normalizeFileUrl(url)), true);

/** A plain byte type: with application/pdf some phones show the file instead of saving it. */
export function saveBytes(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" })), a = document.createElement("a");
  a.href = url; a.download = safePart(name); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export function openTab(url: string) {
  const a = document.createElement("a");
  a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; document.body.append(a); a.click(); a.remove();
}

/** "saved", or the address when only the browser itself can fetch it. Throws SubmissionError when Moodle gave a final answer. */
export async function downloadOne(f: OneFile, o: { load: Load; address: () => string; save?: typeof saveBytes; signal?: AbortSignal }): Promise<"saved" | { address: string }> {
  if ((f.size ?? 0) > MAX_FILE) return { address: o.address() }; // too large to hold in memory
  let bytes: Uint8Array;
  try { bytes = await o.load({ url: f.fileurl, name: f.filename, section: "", sectionId: "", folder: "", kind: "other" }, o.signal ?? new AbortController().signal); }
  catch (e) {
    if (e instanceof SubmissionError && (e.code === "expired" || e.code === "missing" || e.code === "moodle")) throw e;
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw e;
    return { address: o.address() };
  }
  (o.save ?? saveBytes)(bytes, f.filename);
  return "saved";
}
