/**
 * The sync, running: watches the database for changes, sends them a few seconds later, and looks for news when the app
 * comes back to the front or another device says so. Loaded only once a cloud is connected and the vault is open; never in
 * the demo.
 */
import Dexie from "dexie";
import { activeProvider, FOREIGN, PENDING, type SyncOptions, type SyncResult } from "../cloud";
import { FILES_ON, phoneFolders } from "../cloud/files";
import { cloudErrorKind } from "../cloud/errors";
import { applySyncedLook, captureLook } from "../cloud/look";
import type { CloudProvider } from "../cloud/types";
import { internals, vault, type VaultMeta } from "../crypto/vault";
import { db, dropOrphanCourses, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import i18n, { i18nReady } from "../i18n";
import { backoffMs } from "./backoff";
import { FilesSync, pruneDue } from "./blobs";
import { CHECK, describe, getMeta, mayWrite, me, setMeta, type Me } from "./device";
import { MANIFEST, Revoked, Stopped, SyncEngine, vaultInCloud, type Result, type ShardStore } from "./engine";
import { keepNewCode, oldKey } from "./join";
import { dirtyShards, stampNotes, stampShard } from "./local";
import { newestFor } from "./manifest";
import { announce, BOOKS, LIST, listen, ping, relayWire, type Ping, type Wire } from "./nostrPing";
import { makeKeys, WrongKey, type Keys } from "./seal";
import { withTabLock } from "./tabs";
import { FILES, LIVE, NOTES, SHARDS, shardsOf, VAULT } from "./tables";

export interface Status { state: "ok" | "syncing" | "error" | "paused" | "foreign" | "off"; at: number; error?: string; bad?: string[] }
const say = (s: Omit<Status, "at">) => setMeta("status", { ...s, at: Date.now() } satisfies Status);
export const REMOVED = "removed", LOCK = "havruta-cloud-sync";
const HEAVY = 3 * 60_000, SMALL = 3 * 1024 * 1024;

export const thisDevice = async (): Promise<Me> => { await i18nReady; return me((type, office) => i18n.t(`devices.type.${office ? "office" : type}`)); };
export const copyTitle = (title: string, device: string) => i18n.t("devices.copyTitle", { title, device });

/** What the sync works with now, for whoever needs it outside a sync (opening a file, removing a device). */
export interface Kit { p: CloudProvider; store: ShardStore; keys: Keys; me: Me }
export async function kit(p?: CloudProvider | null): Promise<Kit> {
  p ??= await activeProvider(); const raw = internals.raw();
  if (isDemo() || !p?.store || !(await p.connected())) throw new Error("NO_CLOUD"); if (!raw) throw new Error("LOCKED");
  return { p, store: await p.store(), keys: await makeKeys(raw, await getMeta("keyEpoch", 1)), me: await thisDevice() };
}
const keyOf = (keys: Keys) => (epoch: number) => (epoch === keys.epoch ? keys.shard : oldKey(epoch));
const booksOn = async (p: CloudProvider) => !!p.books && (await getKV<boolean>("settings.syncBooks", false));
export const filesOf = async (k: Kit, o: { folders?: Set<string>; inline?: number; goneOnly?: boolean } = {}) => new FilesSync({ db, store: k.store, keys: k.keys, keyOf: keyOf(k.keys), me: k.me.id, books: await booksOn(k.p), ...o });

/** Another cloud, or another account in it: what was agreed on belongs to the one before. */
async function settleIn(place: string) {
  if ((await getMeta("place", "")) === place) return;
  await db.transaction("rw", db.syncMeta, db.syncRows, async () => {
    await db.syncRows.toCollection().modify((r) => { delete r.base; delete r.keep; r.dirty = 1; });
    await db.syncRows.where("d").equals(FILES).delete();
    await db.syncMeta.bulkDelete(["known", "manifest", "say", "folderId", "joined", "wrapAt", "badManifest"]); await db.syncMeta.put({ key: "place", value: place });
  });
}

let engine: SyncEngine | null = null;
interface Opts extends SyncOptions { only?: string[]; changed?: string[]; /** In the background. */ quiet?: boolean; /** Say in the list what this device has taken in. */ tell?: boolean }
/** Asked for by the student: everything, to the end. */
export async function syncV2(p: CloudProvider, o: Opts = {}): Promise<SyncResult> {
  const step = (x: Opts) => withTabLock(LOCK, () => once(p, x), { wait: true }), r = (await step({ ...o, tell: true }))!; start(); if (r.foreign) return r;
  while (filesLeft) { await sendFiles(); await step({ quiet: true, only: [], changed: [FILES] }); if (r.files) r.files.up += sentNow; if (filesLeft && !sentNow) break; }
  await heavy(p, r); if ((await dirtyShards(db)).includes(FILES)) await step({ quiet: true, only: [], changed: [FILES] }); return r; // what was deleted in the notebooks
}

/** Files still to be sent, and how many the last round sent. */
let filesLeft = 0, sentNow = 0, sending: Promise<void> | null = null;
/**
 * The files themselves go up beside the sync and not inside it, so a folder of lectures doesn't hold back a note or the timer.
 * Every few seconds the list names what has arrived.
 */
function sendFiles(): Promise<void> {
  return (sending ??= (async () => {
    sentNow = 0;
    const k = await kit(), f = await filesOf(k); let last = Date.now();
    await f.send({ may: async () => { if (leaving || !vault.isUnlocked() || (await getMeta(REMOVED, null))) throw new Stopped(); await mayWrite(); }, sent: () => { sentNow++; if (Date.now() - last > 4000) { last = Date.now(); listFiles(); } } });
  })().finally(() => { sending = null; }));
}
const listFiles = () => { if (on) { changed.add(FILES); later(0, true); } };

async function once(p: CloudProvider, o: Opts): Promise<SyncResult> {
  if (await getMeta(REMOVED, null)) throw new Revoked();
  const none: SyncResult = { pulled: false }; await say({ state: "syncing" });
  const noted = await db.syncOutbox.toCollection().primaryKeys(); // what is marked while this runs waits for the next one
  try {
    if (!o.only) await captureLook();
    let k = await kit(p); await settleIn(`${p.id}|${await p.connected()}`);
    if (await getMeta(CHECK, 0)) { await bare(k).look(); await setMeta(CHECK, 0); } // nothing before the cloud says it is still one of the devices
    const plain = k.store; k = { ...k, store: { get: (x) => plain.get(x), put: (...x) => plain.put(...x), remove: (x) => plain.remove(x), putOnce: async (...x) => { if (engine?.halted) throw new Stopped(); return plain.putOnce(...x); } } }; // a file on its way stops too
    const foreign = async () => { await setKV(FOREIGN, p.id); await say({ state: "foreign" }); return { ...none, foreign: true }; };
    if (!(await getMeta("joined", 0))) {
      if (!(await k.store.get(MANIFEST)) && !(await vaultInCloud(k.store)) && (await importV1(p, o.replace)) === "foreign") return await foreign();
      await setMeta("joined", Date.now());
    }
    if (o.replace) { // the others' epoch is passed, so what is left of theirs is never taken for ours
      const there = await vaultInCloud(k.store), at = Math.max(k.keys.epoch, there?.epoch ?? 0) + 1; await setMeta("keyEpoch", at); k = { ...k, keys: await makeKeys(internals.raw()!, at) };
    }
    const carries = await getKV<boolean>(FILES_ON, false), files = carries ? await filesOf(k, { folders: o.quiet ? await linked() : await phoneFolders(), inline: SMALL }) : (await booksOn(p)) ? await filesOf(k, { goneOnly: true }) : undefined, how = !files ? "" : carries ? "all" : "gone", secrets = await getKV<boolean>("settings.syncVault", true);
    if ((await getMeta("filesHow", how)) !== how) { const { [FILES]: _, ...rest } = await getMeta<Record<string, unknown>>("known", {}); await setMeta("known", rest); } await setMeta("filesHow", how); // turned on now: the list is read from its start
    if (files && (await pruneDue(db, Date.now()))) await setMeta("say", [...new Set([...(await getMeta<string[]>("say", [])), FILES])]); // the list is read first, so nothing still on it goes
    const had = (await getKV<Record<string, { ct: string }>>("vault.secrets", {}));
    engine = new SyncEngine({ db, store: k.store, keys: k.keys, oldKey, id: k.me.id, replace: o.replace, secrets, files, copyTitle,
      device: () => k.me, wrap: async () => { const m = await db.kv.get("vault.meta"); return m ? { meta: m.value as VaultMeta, at: m.updatedAt } : null; } });
    let r: Result;
    try { r = await engine.sync({ only: o.only, changed: o.changed, tell: o.tell }); }
    catch (e) { if (!(e instanceof WrongKey)) throw e; const out = await foreign(); if (await keepNewCode(k.store).catch(() => false) && !leaving && !o.replace) await askNewCode(); return out; }
    await afterwards(r, k, had);
    const out: SyncResult = { pulled: r.pulled.length > 0, foreign: false };
    await files?.prune().catch((e) => console.warn("blobs", (e as Error).message));
    if (files && carries) { out.files = { up: files.up, down: files.down, gone: files.gone, skipped: files.skipped }; if (files.looked) await setMeta("filesSkipped", files.skipped); }
    filesLeft = files?.left ?? 0; if (!o.tell && newestFor(r.manifest, k.me.id) > (r.manifest.devices[k.me.id]?.saw ?? 0)) tellSoon();
    await db.syncOutbox.bulkDelete(noted);
    await say({ state: "ok", ...(r.bad.length ? { bad: r.bad } : {}) });
    const w = await line(k.keys, k.me.id); if (w && (r.pushed.length || r.list)) await announce(w, k.keys, k.me.id, r);
    return out;
  } catch (e) {
    if (e instanceof Revoked) { await removedHere(e.by); throw e; }
    if (e instanceof Stopped) { await say({ state: "ok" }); throw e; }
    if (cloudErrorKind(e) === "renew") { await say({ state: "paused" }); throw e; } // the hour ended in the middle
    const m = e instanceof Error ? e.message : String(e); await say({ state: "error", error: m }); await setKV("cloud.lastError", `${p.id}|${m}`); throw e;
  } finally { engine = null; }
}
const importV1 = async (p: CloudProvider, replace?: boolean) => (await import("./migrateV1")).importV1(p, replace);
const linked = async () => new Set((await (await import("../notes/folderLink")).folderLinks()).filter((l) => l.phone !== false).map((l) => l.id));

/** What the rest of the app expects after a merge. */
async function afterwards(r: Result, k: Kit, had: Record<string, { ct: string }>) {
  const { pulled } = r, mine = r.manifest.devices[k.me.id];
  if (mine && (mine.editedAt ?? 0) > (k.me.editedAt ?? 0)) await describe({ name: mine.name, officeMode: mine.officeMode }, mine.editedAt); // renamed from another device
  if (pulled.includes(VAULT)) { // an institution connected again on another device: its key came, so it works here too
    const now = await getKV<Record<string, { ct: string }>>("vault.secrets", {});
    for (const a of await db.accounts.toArray()) if (a.status === "expired" && a.tokenRef && now[a.tokenRef] && now[a.tokenRef].ct !== had[a.tokenRef]?.ct) await db.accounts.update(a.id, { status: "ok" });
  }
  if (pulled.includes("courses")) {
    await dropOrphanCourses();
    const on = (await db.degrees.toArray()).filter((d) => d.isActive && !d.deleted).sort((a, b) => b.updatedAt - a.updatedAt); for (const d of on.slice(1)) await db.degrees.update(d.id, { isActive: false });
  }
  if (pulled.includes(LIVE)) await (await import("./live")).applyTimer(k.me.id);
  if (pulled.includes("settings")) {
    const cleared = await getKV<number>("algo.cleared", 0); if (cleared) await db.algoFeedback.where("at").belowOrEqual(cleared).delete();
    await applySyncedLook().catch((e) => console.warn("look", e));
  }
  await Promise.all([setKV(FOREIGN, null), setKV(PENDING, null), setKV("cloud.lastSync", Date.now()), setKV("cloud.lastError", null)]);
}
/**
 * The notebooks and the PDFs as real files, which are not part of the shards. Beside the sync too, for it reads whole folders of the cloud.
 * When something went up, the other devices are told, and look for it at once.
 */
async function heavy(p: CloudProvider, out: SyncResult = { pulled: false }) {
  const books = await booksOn(p); if (!books && !(await getKV<boolean>("settings.syncPdfs", false))) return;
  if (await getMeta(CHECK, 0)) return; await setMeta("heavyAt", Date.now()); let news = false;
  if (books) try { out.books = await (await import("../notes/cloudBooks")).syncBooks(p); news = !!out.books?.news; } catch (e) { out.booksError = e; console.warn("books sync failed", e); }
  else try { out.pdfs = await withTabLock("havruta-pdfs", async () => (await import("../cloud/pdfs")).syncPdfs(p), { wait: true }); news = !!out.pdfs?.news; } catch (e) { out.pdfsError = e; console.warn("pdf sync failed", e); }
  if (on && (await dirtyShards(db)).includes(FILES)) listFiles();
  if (news) try { const k = await kit(p), w = await line(k.keys, k.me.id); if (w) await ping(w, k.keys, { type: "shard", shard: BOOKS, deviceId: k.me.id, ts: Date.now() }); } catch { /* they find it at their next look */ }
}
let heavyJob: Promise<void> | null = null, heavyAgain = false;
function heavySoon(p: CloudProvider) {
  if (heavyJob) { heavyAgain = true; return; }
  heavyJob = heavy(p).catch((e) => console.warn("notebooks sync", (e as Error).message)).finally(() => { heavyJob = null; if (heavyAgain && on) { heavyAgain = false; heavySoon(p); } });
}
/** Nothing on its way beside the sync any more: a file that is in the cloud also has its name on the list. */
export async function settledFiles(): Promise<void> { while (heavyJob || sending) await Promise.allSettled([heavyJob, sending]); }
/** After something changed in the notebooks, or a PDF was written on: first the notes, so a file never comes before what it belongs to. */
export function booksSoon() { if (on) { books = true; go([], 0); } }

/** An engine that only reads and changes the list of devices. */
export const bare = (k: Kit) => new SyncEngine({ db, store: k.store, keys: k.keys, id: k.me.id, device: () => k.me, wrap: async () => null, oldKey, copyTitle });

/* ---------- Removed from another device ---------- */

let leaving = false;
/** This device is being left on purpose: nothing starts again. */ export const setQuiet = () => { leaving = true; };
/** For tests, where no reload follows. */ export const resetLeaving = () => { leaving = false; };
/** The code was replaced on another device: the lock screen asks for the new one, once. The old one still opens this device, and then the sync waits. */
async function askNewCode() { (await import("./office")).lockAll(); await i18nReady; (await import("../components/fx")).toast(i18n.t("lock.newBody"), 8000); }
/** Nothing more goes out, and everything of the student's goes from this device. The flag comes first: if the page closes in the middle, the next start (RemovedNotice.tsx) finishes it. */
export async function removedHere(by = "") {
  engine?.stop(); await setMeta(REMOVED, by || "?"); halt(); if (leaving) return; leaving = true;
  try { localStorage.setItem("havruta.removed", "wipe"); } catch { /* storage is blocked */ }
  const p = await activeProvider().catch(() => null); if (p) await (await import("./devices")).signOut(p, 2500);
  vault.lock(); await (await import("../db/wipe")).wipeDevice({ everything: true, removed: true });
}

/** Asks the cloud whether this device was removed. True: it wasn't. If it was, everything is deleted here. False: no answer, so nothing may go up yet. */
export async function verify(): Promise<boolean> {
  try {
    const p = await activeProvider(); if (!p || !navigator.onLine || !(await p.silentReady())) return false;
    const k = await kit(p); let late: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([bare(k).look(), new Promise((_, no) => { late = setTimeout(() => no(new Error("offline")), ANSWER); })]); } finally { clearTimeout(late); }
    await setMeta(CHECK, 0); return true;
  } catch (e) { if (e instanceof Revoked) await removedHere(e.by); return false; }
}
const ANSWER = 15_000;

/* ---------- Live messages ---------- */

let wire: Wire | null = null, heard: { sk: string; stop: () => void } | null = null;
/** For the tests. */ export const useWire = (w: Wire | null) => { heard?.stop(); heard = null; wire = w; };
async function line(keys: Keys, id: string): Promise<Wire | null> {
  try {
    wire ??= await relayWire(); if (!wire) return null;
    const sk = keys.pingSk.join(); if (heard?.sk !== sk) { heard?.stop(); heard = { sk, stop: listen(wire, keys, id, (m) => void hear(m, id).catch((e) => console.warn("live message", (e as Error).message))) }; }
    return wire;
  } catch { return null; }
}
async function hear(m: Ping, id: string) {
  if (m.type === "revoke") {
    if (m.targetDeviceId !== id) { go(undefined, 50); return; } // another one was removed: the list says so
    engine?.stop(); // nothing more goes out while it is checked
    // The message alone deletes nothing: whoever holds a removed device could send one. Only the list in the cloud decides.
    const asked = await getMeta(CHECK, 0); await setMeta(CHECK, asked || Date.now());
    if (await verify()) return go();
    // No answer now: locked, and nothing goes up until there is one. Once for each question, so repeating the message can't keep the student out.
    if (asked || leaving || !vault.isUnlocked()) return;
    (await import("./office")).lockAll(); await i18nReady; (await import("../components/fx")).toast(i18n.t("devices.checking"), 12_000);
    return;
  }
  const known = m.shard ? (await getMeta<Record<string, { rev: number }>>("known", {}))[m.shard] : undefined;
  if (known && m.rev && known.rev >= m.rev) return;
  if (m.shard === BOOKS) books = true;
  go(m.shard && m.shard !== BOOKS ? (m.shard === LIST ? [] : [m.shard]) : undefined, 50);
}

/* ---------- Watching ---------- */

const SOON = 3000, FILES_SOON = 2000, LATEST = 20_000, EVERY = 90_000, TELL = 15_000;
let on = false, timer: ReturnType<typeof setTimeout> | undefined, tick: ReturnType<typeof setInterval> | undefined, since = 0, lastLook = 0, due = 0, again = false, busy = false, books = false, tell = false, run = 0, telling: ReturnType<typeof setTimeout> | undefined, want: "all" | Set<string> | null = null, off: (() => void)[] = [];
const domainsOf = (table: string) => (table === "notes" ? [NOTES] : table === "kv" ? [VAULT, "settings", "grades"] : shardsOf(table));

/** Marks shards as changed here. Kept in the database, so a page that closes in between sends them next time. */
export async function mark(domains: string[], now = Date.now()) {
  await db.transaction("rw", db.syncOutbox, async () => { const have = new Set((await db.syncOutbox.toArray()).map((r) => r.domain)); await db.syncOutbox.bulkAdd(domains.filter((d) => !have.has(d)).map((domain) => ({ domain, dirtyAt: now, retryCount: 0 }))); });
}
const changed = new Set<string>();
function onChange(parts: object) {
  let any = false, file = false;
  for (const key of Object.keys(parts)) { const m = /^idb:\/\/([^/]+)\/([^/]+)\//.exec(key); if (m?.[1] === db.name) for (const d of domainsOf(m[2])) { changed.add(d); any = true; file ||= d === FILES; } }
  if (any && vault.isUnlocked()) later(file ? FILES_SOON : SOON);
}
/** After `ms` with no further change, but never later than 20 seconds after the first. `now`: a change that comes after it doesn't put it off. */
function later(ms: number, now = false) {
  const at = Date.now(); since ||= at; if (now) due = Math.min(due || Infinity, at + ms);
  clearTimeout(timer); timer = setTimeout(() => void flush(), Math.max(0, Math.min(ms, since + LATEST - at, due ? due - at : Infinity)));
}
/** A little after something came: the list says that this device has it. Together for what comes in a row. */
function tellSoon() { if (!on) return; telling ??= setTimeout(() => { telling = undefined; if (on) { tell = true; go([], 0); } }, TELL); }
/** Looks for news: everywhere, or in these shards. */
function go(few?: string[], ms = 0) {
  if (!few) want = "all"; else if (want !== "all") { want ??= new Set(); for (const k of few) want.add(k); }
  later(ms, true);
}

async function allowed(): Promise<CloudProvider | null> {
  if (isDemo() || !vault.isUnlocked() || (await getMeta(REMOVED, null))) return null;
  const p = await activeProvider(); if (!p?.store || !(await getKV<boolean>("settings.autoSync", true)) || !(await p.connected())) return null;
  if ((await getKV<string | null>(FOREIGN, null)) === p.id || !navigator.onLine) return null;
  if (!(await p.silentReady())) { await say({ state: "paused" }); return null; } // Google wants a click once an hour
  return p;
}
/** Notes what changed here (also with no network), and syncs when there is something to send or to look for. */
export async function flush(): Promise<void> {
  if (busy) { again = true; return; }
  busy = true; clearTimeout(timer); since = 0; due = 0;
  const asked = want, few = asked instanceof Set ? [...asked] : undefined, now = Date.now(), mine = run, files = books, say1 = tell; want = null; books = tell = false;
  try {
    if (!vault.isUnlocked() || isDemo()) return;
    const fresh = [...changed]; changed.clear(); if (fresh.length) await mark(fresh, now);
    const rows = await db.syncOutbox.toArray(), names = [...new Set(rows.map((r) => r.domain))], { id } = await thisDevice();
    await withTabLock(LOCK, async () => { for (const d of names) if (d === NOTES) await stampNotes(db, id, now); else if (SHARDS[d] || d === VAULT) await stampShard(db, d, id, now); }, { wait: true });
    const p = await allowed(), left = new Set(await dirtyShards(db)); if (!(await getKV<boolean>("settings.syncVault", true))) left.delete(VAULT);
    const waits = (d: string) => (d === NOTES ? [...left].some((x) => x.startsWith(NOTES)) : left.has(d) || (d === FILES && !!p)), waiting = left.size > 0 || names.some(waits);
    await db.syncOutbox.bulkDelete(rows.filter((r) => !waits(r.domain)).map((r) => r.id!)); // touched, but nothing the others don't have
    if (!p) { books ||= files; return; } if (!waiting && !asked) return;
    if (asked === "all") lastLook = now;
    await withTabLock(LOCK, async () => mine !== run ? undefined /* stopped while it waited */ : once(p, { quiet: true, changed: names.includes(FILES) ? [FILES] : [], only: asked === "all" ? undefined : few ?? [], tell: say1 || asked === "all" }), { wait: true });
    if (files || now - (await getMeta("heavyAt", 0)) > HEAVY) heavySoon(p);
    if (filesLeft && !sending) void sendFiles().then(() => { if (sentNow) listFiles(); }, (e) => { if (!(e instanceof Stopped)) console.warn("files", (e as Error).message); });
  } catch (e) {
    if (e instanceof Revoked || e instanceof Stopped) return;
    books ||= files; console.warn("sync", e instanceof Error ? e.message : e);
    const m = e instanceof Error ? e.message : String(e); let tries = 1;
    await db.syncOutbox.toCollection().modify((r) => { r.retryCount++; r.lastError = m; tries = Math.max(tries, r.retryCount); }).catch(() => {});
    if (on) { want = "all"; clearTimeout(timer); timer = setTimeout(() => void flush(), backoffMs(tries)); }
  } finally { busy = false; if (on && (again || due)) later(0, true); else if (changed.size && on) later(SOON); again = false; }
}

/** Live things (the focus timer, the page of a PDF): sent sooner. */
export function liveSoon(ms = 300) { if (on) { void mark([LIVE]).then(() => later(ms, true)); } }

export function start() {
  if (on || leaving || isDemo() || !vault.isUnlocked()) return; on = books = true;
  void getMeta<string | null>(REMOVED, null).then((by) => { if (by) return removedHere(by); });
  const listenTo = (t: EventTarget, name: string, f: () => void) => { t.addEventListener(name, f); off.push(() => t.removeEventListener(name, f)); };
  Dexie.on("storagemutated", onChange); off.push(() => Dexie.on("storagemutated").unsubscribe(onChange));
  const wake = () => { if (document.visibilityState === "visible" && Date.now() - lastLook > 10_000) go(); };
  listenTo(document, "visibilitychange", () => { if (document.visibilityState === "visible") wake(); else if (changed.size) { clearTimeout(timer); void flush(); } });
  listenTo(window, "online", () => go()); listenTo(window, "focus", wake);
  tick = setInterval(() => { if (document.visibilityState === "visible") wake(); }, EVERY);
  off.push(vault.subscribe(() => { if (!vault.isUnlocked()) halt(); }));
  let live: (() => void) | undefined, over = false; off.push(() => { over = true; live?.(); });
  void import("./live").then(async (m) => { if (over) return; live = m.startLive((await thisDevice())); if (over) live(); }).catch(() => {});
  void mark([VAULT, ...Object.keys(SHARDS), NOTES]).then(() => { if (on) go(); }); // changed while nothing was watching
}
/** Locked or removed: nothing runs and nothing listens. Unlocking starts again (cloud/index.ts). */
export function halt() {
  engine?.stop(); on = false; run++; clearTimeout(timer); clearInterval(tick); clearTimeout(telling); telling = undefined; due = 0; again = books = tell = heavyAgain = false; for (const f of off) f(); off = []; changed.clear(); want = null; since = 0;
  heard?.stop(); heard = null;
}
