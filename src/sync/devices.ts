/** What the student does about their devices: a name, taking one off from far away, and leaving this one. */
import { activeProvider, BACKUP, syncNow, VAULT } from "../cloud";
import type { CloudProvider } from "../cloud/types";
import { vault } from "../crypto/vault";
import { db } from "../db/db";
import { isDemo } from "../demo/mode";
import { describe } from "./device";
import { replaceCode } from "./join";
import { MANIFEST, Revoked } from "./engine";
import { waitingCount } from "./local";
import type { Manifest } from "./manifest";
import { LIST, ping, relayWire, type Wire } from "./nostrPing";
import { bare, halt, kit, LOCK, removedHere, setQuiet, settledFiles, thisDevice, type Kit } from "./run";
import { withTabLock } from "./tabs";

const edit = async (change: (m: Manifest) => Manifest) => { await (await activeProvider())?.renew?.(); return withTabLock(LOCK, async () => { const k = await kit(); if (!(await k.store.get(MANIFEST))) throw new Error("NOT_YET"); /* never the first to write it: that is a whole sync, which looks for an older backup */ return { k, m: await bare(k).editManifest(change) }; }, { wait: true }).then((x) => x!, async (e) => { if (e instanceof Revoked) await removedHere(e.by); throw e; }); }; // removed itself: it has no say about the others
const with_ = (m: Manifest, id: string, o: Partial<Manifest["devices"][string]>): Manifest => (m.devices[id] ? { ...m, devices: { ...m.devices, [id]: { ...m.devices[id], ...o } } } : m);

/** The list changed: every open device looks at it now, and not at its next look. */
const tell = async ({ k }: { k: Kit }, wire?: Wire) => { const w = wire ?? (await relayWire().catch(() => null)); if (w) await ping(w, k.keys, { type: "shard", shard: LIST, deviceId: k.me.id, ts: Date.now() }); };
/** Another device's name, from here. It takes it at its next sync. */
export const renameDevice = async (id: string, name: string) => { const n = name.trim().slice(0, 60); if (n) await tell(await edit((m) => with_(m, id, { name: n, editedAt: Date.now() }))); };
/** This device: kept here at once, and told to the others when the cloud can be reached. */
export async function setThisDevice(o: Parameters<typeof describe>[0]) {
  await describe(o); if (o.name === undefined && o.officeMode === undefined) return;
  if (!(await (await activeProvider())?.silentReady())) return; // not worth a window: the next sync says it
  const me = await thisDevice(); await edit((m) => with_(m, me.id, { name: me.name, officeMode: me.officeMode, editedAt: me.editedAt })).then((x) => tell(x)).catch(() => { /* no cloud, or not now: the next sync says it */ });
}
/** Marks it removed in the cloud and says so at once: that device checks and goes, and the others see it in their list (run.ts, `hear`). */
export async function removeDevice(id: string, wire?: Wire): Promise<void> {
  const now = Date.now(), me = (await thisDevice()).id; if (id === me) throw new Error("THIS_DEVICE");
  const { k } = await edit((m) => with_(m, id, { revokedAt: now, revokedBy: me }));
  const w = wire ?? (await relayWire().catch(() => null)); if (w) await ping(w, k.keys, { type: "revoke", deviceId: me, targetDeviceId: id, ts: now });
}
/** A new code with a new key: what is written from now on can't be read with the old one. Gives the new recovery key, which is shown once; the old one no longer opens anything here. */
let before: Kit | null = null; // the others still listen with the key before this one
export const newCode = async (pin: string): Promise<string> => (await withTabLock(LOCK, async () => { const k = await kit().catch(() => null); await replaceCode(pin); before ??= k; return vault.createRecoveryKey(); }, { wait: true }))!;
/**
 * Seals the cloud again with the new key. With `dropOld`, and only once every shard was opened with the new key, the backup of older
 * versions is deleted too, because the old code opens it. Says whether there was one. Can be asked again when it fails.
 */
export async function finishCode(o: { dropOld?: boolean } = {}, wire?: Wire): Promise<"deleted" | "none" | "kept"> {
  const p = await activeProvider(); if (!p?.store) return "kept";
  const r = await syncNow(p); if (r.foreign) throw new Error("CONFLICT");
  await withTabLock(LOCK, async () => bare(await kit(p)).sealAll(), { wait: true });
  if (before) { void tell({ k: before }, wire).catch(() => { /* they find it at their next look */ }); before = null; }
  if (!o.dropOld || !p.remove) return "kept";
  let any = false; for (const name of [VAULT, BACKUP]) any = (await p.remove(name)) || any;
  return any ? "deleted" : "none";
}

export class NotSent extends Error { constructor(public why: unknown) { super("NOT_SENT"); } }
/**
 * Leaves this computer with nothing of the student's on it. With `flush`, what is waiting goes to the cloud first, and
 * when it can't, nothing is deleted (NotSent). The cloud and the other devices stay as they are.
 */
export async function leaveDevice(o: { flush: boolean }): Promise<void> {
  if (isDemo()) return;
  const p = await activeProvider(), on = !!p && !!(await p.connected().catch(() => null));
  if (p && !on && o.flush) throw new NotSent(new Error("NOT_SIGNED_IN"));
  if (on && o.flush) {
    try { await settledFiles(); let r = await syncNow(p); if (r.foreign) throw new Error("FOREIGN"); if (r.booksError || r.pdfsError) r = await syncNow(p); const bad = r.filesError ?? r.booksError ?? r.pdfsError; if (bad) throw bad; if (p.store && (await waitingCount(db))) await syncNow(p); if (p.store && (await waitingCount(db))) throw new Error("PENDING"); }
    catch (e) { throw new NotSent(e); }
  }
  setQuiet(); halt(); if (on) await Promise.race([settledFiles(), new Promise((r) => setTimeout(r, 10_000))]); // half a file there would come back as a second one on the others
  if (on && p.store && (await p.silentReady().catch(() => false))) {
    const me = (await thisDevice()).id, bye = edit((m) => with_(m, me, { leftAt: Date.now() })).then((x) => tell(x)).catch(() => { /* it will just look like a device that isn't used */ });
    await Promise.race([bye, new Promise((r) => setTimeout(r, 8000))]);
  }
  if (on) await signOut(p);
  vault.lock(); await (await import("../db/wipe")).wipeDevice({ everything: true });
}
/** Only this device's own access. Google has no such thing: taking the permission back would stop the other devices too, so it is forgotten here and ends by itself within the hour. */
export const signOut = (p: CloudProvider, ms = 6000) => Promise.race([(p.forget ?? p.disconnect).call(p).catch(() => {}), new Promise<void>((r) => setTimeout(r, ms))]);
