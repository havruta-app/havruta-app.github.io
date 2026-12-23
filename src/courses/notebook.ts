/** A link to the student's own notebook of a course (Notion, OneNote, anything on https). Checked when saved and again when shown, since a backup can carry anything. */
export function notebookUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let s = raw.trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(s)) s = `https://${s}`; // "notion.so/…" as it is copied from some places
  if (!/^https:\/\//i.test(s) || s.length > 2000) return undefined;
  try { const u = new URL(s); return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.toString() : undefined; } catch { return undefined; }
}
/** "Notion" for Notion's own addresses; for anything else the caller says "external notebook". */
export function notebookLabel(url: string): string | undefined {
  try { return /(^|\.)notion\.(so|site|com)$/i.test(new URL(url).hostname) ? "Notion" : undefined; } catch { return undefined; }
}
