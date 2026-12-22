/** Saving a note from its editor, in one step, without losing text that arrived from another tab or from the cloud meanwhile. */
import { db } from "../db/db";
import { MAX_VERSIONS, withVersion } from "./notes";

export interface Typed { title: string; body: string; /** The text this editor started from. */ base: string; /** The title it started from. */ baseTitle: string }

/** Returns the text now stored, or null when there was nothing to write. */
export function saveNote(id: string, x: Typed, now = Date.now()): Promise<string | null> {
  return db.transaction("rw", db.notes, async () => {
    const cur = await db.notes.get(id);
    if (!cur) return null;
    const body = x.body === x.base ? cur.body : x.body; // only the title was edited here: keep the newest text
    const title = x.title === x.baseTitle ? cur.title : x.title; // renamed elsewhere meanwhile: keep that name
    if (cur.body === body && cur.title === title) return null;
    // Someone else changed it since: their text becomes an earlier version, never lost.
    const clash = cur.body !== x.base && cur.body !== body && !!cur.body.trim();
    const versions = clash ? [...cur.versions, { at: now, body: cur.body }].slice(-MAX_VERSIONS) : withVersion(cur.versions, cur.body, body, now);
    await db.notes.put({ ...cur, title, body, versions, updatedAt: now });
    return body;
  });
}
