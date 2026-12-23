/** Small helpers for links to course files. The ZIP itself is in bulkDownload.ts, loaded only when asked for. */
import type { CourseSection } from "../db/db";

export const hasFiles = (sections: CourseSection[]) => sections.some((s) => s.modules.some((m) => m.modname !== "url" && m.files?.some((f) => /pluginfile\.php\/|\/mod\/resource\/view\.php/.test(f.fileurl))));

/** The same address as a download, or as a page to look at. */
export function withDownload(url: string, on: boolean): string {
  const u = new URL(url);
  if (on) u.searchParams.set("forcedownload", "1"); else u.searchParams.delete("forcedownload");
  return u.toString();
}

/** Hands an address to the browser's own downloader. In a hidden frame, so a login page instead of a file never replaces Havruta. */
export function browserDownload(url: string) {
  const f = document.createElement("iframe");
  f.hidden = true; f.referrerPolicy = "no-referrer"; f.src = url;
  document.body.append(f);
  setTimeout(() => f.remove(), 60_000);
}
