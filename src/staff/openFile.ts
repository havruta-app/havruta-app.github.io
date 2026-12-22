/** Brings a submitted file into memory: from the cache, the demo samples, or Moodle. */
import type { Account } from "../db/db";
import { isDemo } from "../demo/mode";
import { detectExtension } from "../moodle/extension";
import { loadSubmission, submissionCache, type Loaded } from "./submissionLoader";

export interface SubFile { name: string; url: string }
export async function openFile(file: SubFile, account: Account | undefined, signal: AbortSignal, onProgress?: (a: number, b: number) => void): Promise<Loaded> {
  const had = submissionCache.get(file.url);
  if (had) return had;
  const ticket = submissionCache.ticket();
  let r: Loaded;
  if (isDemo()) r = { bytes: (await import("./demoFiles")).demoBytes(file.url), type: "", via: "direct" };
  else {
    await detectExtension(300);
    const { proxyUrl } = await import("../moodle/sync");
    r = await loadSubmission(file.url, file.name, { siteUrl: account?.siteUrl, proxyUrl: await proxyUrl(), signal, onProgress });
  }
  submissionCache.put(file.url, r, ticket);
  return r;
}
