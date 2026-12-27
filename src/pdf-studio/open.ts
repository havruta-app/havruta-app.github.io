/** Addresses of the PDF studio, and going there. Small: the screens that link to it load this and nothing else. */
import { fromUrl, segments } from "../components/hooks";

export const fileHref = (id: string) => `#/pdf/f/${encodeURIComponent(id)}`;
export const moodleHref = (courseId: string, url: string, name: string) => `#/pdf/m/${encodeURIComponent(courseId)}?${new URLSearchParams({ u: url, n: name })}`;
export type Where = { kind: "file"; id: string } | { kind: "moodle"; courseId: string; url: string; name: string } | null;
export function whereOf(hash: string): Where {
  const [page, kind, id] = segments(hash); if (page !== "pdf" || !id) return null;
  if (kind === "f") return { kind: "file", id: fromUrl(id) };
  const q = new URLSearchParams(hash.split("?")[1] ?? ""), url = q.get("u") ?? "";
  return kind === "m" && /^https?:\/\//.test(url) ? { kind: "moodle", courseId: fromUrl(id), url, name: q.get("n")?.slice(0, 200) || "PDF" } : null;
}
let came = false;
export function openStudio(href: string) { came = true; location.hash = href; }
/** Back to where the file was opened from, or to its course. */
export function leaveStudio(courseId?: string) { if (came && history.length > 1) { came = false; history.back(); } else location.hash = courseId && courseId !== "general" ? `#/course/${encodeURIComponent(courseId)}` : "#/notes"; }
