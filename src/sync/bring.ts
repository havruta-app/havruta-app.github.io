/** Brings a file that is only in the cloud to this device. */
import { activeProvider } from "../cloud";
import { db } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import type { FileRec } from "./blobs";
import { getMeta } from "./device";
import { filesOf, kit, LOCK } from "./run";
import { withTabLock } from "./tabs";

const going = new Map<string, Promise<MyFile>>(); // asked for twice at once (split view): brought once
const fetchOne = (id: string): Promise<MyFile> => { const now = going.get(id) ?? withTabLock(LOCK, async () => (await filesOf(await kit())).open(id), { wait: true }).then((f) => f!).finally(() => going.delete(id)); going.set(id, now); return now; };
/** Opened by the student, so an access that ended is asked for again. */
export const bring = async (id: string): Promise<MyFile> => { await (await activeProvider())?.renew?.(); return fetchOne(id); };
const PAGE = 5 * 1024 * 1024;
/** A page made by hand, for its small picture. Not on a shared computer, which keeps only what is open. */
export async function bringPage(id: string): Promise<MyFile | undefined> {
  if (!navigator.onLine || (await getMeta("officeMode", false))) return undefined;
  const v = ((await db.syncRows.get(["files", `file:${id}`]))?.keep as { v?: FileRec } | undefined)?.v; return v?.paper && v.size <= PAGE ? fetchOne(id) : undefined;
}
