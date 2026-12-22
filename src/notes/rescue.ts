/**
 * The last words before a refresh. The database can't finish writing while the page is closing, so what was not saved
 * yet is put aside in one quick step, and goes into its note the next time the notebook opens.
 */
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { MAX_VERSIONS, withVersion } from "./notes";

const prefix = () => (isDemo() ? "havruta.demo.note.rescue." : "havruta.note.rescue.");
interface Rescue { id: string; title: string; body: string; at: number }

export function putAside(r: Rescue) { try { localStorage.setItem(prefix() + r.id, JSON.stringify(r)); } catch { /* storage is full: the usual save may still make it */ } }
export function dropAside(id: string) { try { localStorage.removeItem(prefix() + id); } catch { /* nothing to drop */ } }

/** Brings back what was put aside. If the note changed since, the text is kept among its earlier versions. Returns how many. */
export async function recoverNotes(): Promise<number> {
  let n = 0, keys: string[] = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix())); } catch { return 0; }
  for (const k of keys) {
    let r: Rescue | null = null;
    try { r = JSON.parse(localStorage.getItem(k) ?? "null") as Rescue | null; } catch { /* broken: dropped below */ }
    if (r && typeof r.id === "string" && typeof r.body === "string" && typeof r.at === "number") {
      const back = r;
      await db.transaction("rw", db.notes, async () => {
        const cur = await db.notes.get(back.id);
        if (!cur || cur.deleted) return;
        const title = (typeof back.title === "string" && back.title.trim()) || cur.title;
        if (cur.updatedAt <= back.at) {
          if (cur.body === back.body && cur.title === title) return;
          await db.notes.put({ ...cur, title, body: back.body, versions: withVersion(cur.versions, cur.body, back.body, back.at), updatedAt: Date.now() });
        } else {
          if (cur.body === back.body || cur.versions.some((v) => v.body === back.body) || !back.body.trim()) return;
          await db.notes.put({ ...cur, versions: [...cur.versions, { at: back.at, body: back.body }].slice(-MAX_VERSIONS), updatedAt: Date.now() });
        }
        n++;
      });
    }
    try { localStorage.removeItem(k); } catch { /* blocked storage */ }
  }
  return n;
}
