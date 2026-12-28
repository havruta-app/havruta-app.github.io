/**
 * The first time a cloud is synced shard by shard: what the older versions kept there, in one file, is joined into this
 * device first. The old files are only read. They stay as they were, as something to go back to.
 */
import { readBoth } from "../cloud";
import { FILES_ON, syncFiles } from "../cloud/files";
import type { CloudProvider } from "../cloud/types";
import { keepCopy } from "../backup/copies";
import { vault } from "../crypto/vault";
import { owns, takeMissing } from "../crypto/vaultJoin";
import { db, getKV } from "../db/db";
import { importSnapshot } from "../db/snapshot";
import { setMeta } from "./device";

export async function importV1(p: CloudProvider, replace = false, now = Date.now()): Promise<"none" | "done" | "foreign"> {
  const { remote, theirs } = await readBoth(p); // one that is being written this moment: throws, and the next sync tries again
  if (!remote && !theirs) return "none";
  const sealed = remote?.data.sealedGrades;
  if (!replace && ((theirs && !(await owns(theirs.data))) || (sealed && (await vault.openJSON(sealed)) === null))) return "foreign"; // another code: asked for first, so nothing is left behind
  if (remote) { await keepCopy(); await importSnapshot(remote.data); }
  if (theirs && !replace) await takeMissing(theirs.data, Object.keys(theirs.data.secrets ?? {}).filter((n) => !/^(cloud:|admin-)/.test(n)));
  if (await getKV<boolean>(FILES_ON, false)) await syncFiles(p).catch((e) => console.warn("files from before", e));
  await setMeta("migrated", { at: now, from: p.id, accounts: await db.accounts.count() });
  return "done";
}
