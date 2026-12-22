/**
 * Adds text to the note the student is working on. An open editor keeps its text in memory for a moment before
 * saving, so it gets the text itself; otherwise the newest note of the course is updated, or a first one is made.
 */
import { db } from "../db/db";

type Handler = (text: string) => void;
const open = new Map<string, Handler>();
/** Called by the note editor while it is on screen. */
export function registerEditor(courseId: string, h: Handler): () => void {
  open.set(courseId, h);
  return () => { if (open.get(courseId) === h) open.delete(courseId); };
}
export const joinBlocks = (body: string, add: string) => `${body.replace(/\s+$/, "")}${body.trim() ? "\n\n" : ""}${add}\n`;

export async function appendToNote(courseId: string, text: string, newTitle: string): Promise<void> {
  const h = open.get(courseId);
  if (h) { h(text); return; }
  const now = Date.now();
  await db.transaction("rw", db.notes, async () => {
    const last = (await db.notes.where("courseId").equals(courseId).filter((n) => !n.deleted).toArray()).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (last) await db.notes.put({ ...last, body: joinBlocks(last.body, text), updatedAt: now });
    else await db.notes.put({ id: crypto.randomUUID(), courseId, title: newTitle, body: joinBlocks("", text), tags: [], versions: [], createdAt: now, updatedAt: now });
  });
}

/** A Markdown quote with its source: `> text — [file, p. 14]`. */
export function quoteBlock(text: string, source: string): string {
  const lines = text.slice(0, 4000).split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  return `${lines.map((l) => `> ${l}`).join("\n")} — [${source.replace(/[[\]\n]/g, " ").trim()}]`;
}
