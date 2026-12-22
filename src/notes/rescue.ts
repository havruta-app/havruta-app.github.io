/**
 * The last words before a refresh. The database can't finish writing while the page is closing, so what was not saved
 * yet is put aside in one quick step, and goes into its note the next time the notebook opens.
 */
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { withVersion } from "./notes";

const key = () => (isDemo() ? "havruta.demo.note.rescue" : "havruta.note.rescue");
interface Rescue { id: string; title: string; body: string; at: number }

export function putAside(r: Rescue) { try { localStorage.setItem(key(), JSON.stringify(r)); } catch { /* storage is full: the usual save may still make it */ } }
export function dropAside(id: string) { try { if (localStorage.getItem(key())?.includes(id)) localStorage.removeItem(key()); } catch { /* nothing to drop */ } }

/** Brings the text back unless the note changed since. True when something was recovered. */
export async function recoverNote(): Promise<boolean> {
  let r: Rescue | null = null;
  try { r = JSON.parse(localStorage.getItem(key()) ?? "null") as Rescue | null; } catch { /* broken: dropped below */ }
  if (!r || typeof r.id !== "string" || typeof r.body !== "string") { try { localStorage.removeItem(key()); } catch { /* blocked storage */ } return false; }
  const cur = await db.notes.get(r.id), back = r;
  let done = false;
  if (cur && !cur.deleted && cur.updatedAt <= r.at && (cur.body !== r.body || cur.title !== r.title)) {
    await db.notes.put({ ...cur, title: back.title || cur.title, body: back.body, versions: withVersion(cur.versions, cur.body, back.body, back.at), updatedAt: Date.now() });
    done = true;
  }
  dropAside(r.id);
  return done;
}
