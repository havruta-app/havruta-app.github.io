/** Two versions of one note, written on two devices at once: seeing what differs, and making one of them. Nothing is lost on the way: what isn't chosen stays in the note's history. */
import { db } from "../db/db";
import { lineDiff, MAX_VERSIONS, type Note } from "../notes/notes";

/** A stretch that is the same in both, or that differs. */
export type Block = { same: string[] } | { mine: string[]; theirs: string[] };
export function blocks(mine: string, theirs: string): Block[] {
  const a = mine.split("\n"), b = theirs.split("\n"); let s = 0, e = 0; // long notes mostly agree: only the part between is compared line by line
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const out: Block[] = [], midA = a.slice(s, a.length - e), midB = b.slice(s, b.length - e), same = (l: string[]) => { if (!l.length) return; const last = out[out.length - 1]; if (last && "same" in last) last.same.push(...l); else out.push({ same: [...l] }); };
  same(a.slice(0, s));
  if (!midA.length || !midB.length) { if (midA.length || midB.length) out.push({ mine: midA, theirs: midB }); }
  else for (const l of lineDiff(midA.join("\n"), midB.join("\n"))) {
    if (l.kind === "same") { same([l.text]); continue; }
    let last = out[out.length - 1]; if (!last || "same" in last) out.push(last = { mine: [], theirs: [] });
    (l.kind === "del" ? (last as { mine: string[] }).mine : (last as { theirs: string[] }).theirs).push(l.text);
  }
  same(a.slice(a.length - e)); return out;
}
export interface Pick2 { mine: boolean; theirs: boolean }
/** The text of the chosen sides, in order: this device's first where both stay. */
export const weave = (l: Block[], pick: (i: number) => Pick2) => l.flatMap((b, i) => ("same" in b ? b.same : [...(pick(i).mine ? b.mine : []), ...(pick(i).theirs ? b.theirs : [])])).join("\n");

export interface Pair { note: Note; copy: Note; /** Which of the two was written on this device; null: neither, it only heard of it. */ here: "note" | "copy" | null }
/** The two versions, from either of them. */
export async function pairOf(id: string, me: string): Promise<Pair | null> {
  const n = await db.notes.get(id); if (!n || n.deleted) return null;
  const copy = n.conflictOf ? n : (await copies()).find((c) => c.conflictOf === id); if (!copy) return null;
  const note = n.conflictOf ? await db.notes.get(n.conflictOf) : n; if (!note || note.deleted) return null;
  return { note, copy, here: copy.conflictDeviceId === me ? "copy" : copy.conflictKeptId === me ? "note" : null };
}
export const copies = () => db.notes.where("id").startsWith("cf-").filter((n) => !!n.conflictOf && !n.deleted).sortBy("conflictDetectedAt");

const MARK = /^(.*) \((?:עותק מתנגש|Conflict) — .*\)$/s;
/** One note, with this name and text. Both earlier texts go to its history, and the copy goes to where deleted notes go. */
export async function settle(noteId: string, copyId: string, r: { title: string; body: string }, now = Date.now()): Promise<void> {
  await db.transaction("rw", db.notes, async () => {
    const [n, c] = [await db.notes.get(noteId), await db.notes.get(copyId)]; if (!n || !c?.conflictOf) return;
    const old = [c.body, n.body].filter((b, i, l) => b.trim() && b !== r.body && l.indexOf(b) === i).map((body, i) => ({ at: now + i, body }));
    await db.notes.put({ ...n, title: r.title, body: r.body, versions: [...n.versions, ...old].slice(-MAX_VERSIONS), updatedAt: now });
    await db.notes.update(copyId, { deleted: true, updatedAt: now });
  });
}
export const keepOne = ({ note, copy }: Pair, which: "note" | "copy") => settle(note.id, copy.id, which === "note" ? note : { title: MARK.exec(copy.title)?.[1] ?? copy.title, body: copy.body });
/** Two notes from now on, each on its own. */
export const keepBoth = (copyId: string) => db.transaction("rw", db.notes, async () => {
  const c = await db.notes.get(copyId); if (!c) return; const { conflictOf: _o, conflictDeviceName: _n, conflictDeviceId: _i, conflictDetectedAt: _a, conflictKeptName: _k, conflictKeptId: _d, ...rest } = c; await db.notes.put({ ...rest, updatedAt: Date.now() });
});
