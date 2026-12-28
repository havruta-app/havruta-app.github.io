/**
 * The student's own files between devices: a list (the "files" shard) and the files themselves, each sealed under the
 * hash of what is in it, so a file is sent once and never changes. Another device sees the list at once and brings a file
 * only when it is opened. Off until the student turns "my files" on in the cloud settings.
 */
import type { HavrutaDB, SyncRow } from "../db/db";
import type { MyFile } from "../notes/myFiles";
import type { ShardStore } from "./engine";
import { compareHlc, tickHlc } from "./hlc";
import { KEEP_DELETED } from "./manifest";
import type { MergeOpts } from "./local";
import { markOf, verdict, type Rec, type Recs } from "./merge";
import { openBlob, sealBlob, sha256, ShardCorrupt, type KeyOf, type Keys } from "./seal";
import { FILES } from "./tables";

export const MAX_FILE = 25 * 1024 * 1024, MAX_ALL = 500 * 1024 * 1024, OLD_FOR = 86_400_000;
/** `was`: earlier contents, removed from the cloud a day later (another device may be reading one). */
export interface FileRec { name: string; mime: string; size: number; courseId: string; notebookId?: string; dir?: string; addedAt: number; mod?: number; edited?: number; paper?: string; sha: string; folder?: true; /** The notebooks in the cloud (notes/cloudBooks.ts) don't take it: from a linked folder, or a single file of the computer. */ ext?: true; was?: [string, number][] }
interface Keep { v: FileRec; sig: string; /** The file itself is on this device. */ here: boolean; /** Sent already. */ up?: string; /** Read here from this linked folder, which decides about it. */ link?: string; /** Opened here from another device's folder. */ copy?: true }
type Bytes = Uint8Array<ArrayBuffer>;
const KEY = "file:", blobPath = (sha: string) => `blobs/${sha}.enc`, SAFE = /^[\w-]{4,80}$/;
const sigOf = (f: MyFile) => markOf([f.name, f.courseId, f.notebookId ?? "", f.dir ?? "", f.size, f.lastModified ?? 0]);
const read = async (b: Blob): Promise<Bytes> => new Uint8Array(await b.arrayBuffer());

export interface FilesDeps { db: HavrutaDB; store: ShardStore; keys: Keys; keyOf: KeyOf; me: string; /** Linked folders whose files go too. */ folders?: Set<string>;
  /** The notebooks go to the cloud as files of their own: only what they leave out goes here (`ext`). */ books?: boolean;
  /** The student keeps files out of the sync, and the notebooks carry them: only what was deleted goes through here. */ goneOnly?: boolean;
  /** More than this many bytes to send are left for `send`, which doesn't hold the rest of the sync. */ inline?: number; now?: () => number }
export class FilesSync {
  skipped = 0; up = 0; down = 0; gone = 0; /** Still to be sent. */ left = 0; /** The files here were gone over, so `skipped` is known. */ looked = false;
  private listed = false;
  constructor(private d: FilesDeps) {}
  private now = () => (this.d.now ?? Date.now)();
  /** Goes with the notebooks and not here. */
  private mirrored = (v?: FileRec) => !!this.d.goneOnly || (!!this.d.books && !v?.ext && !v?.folder);
  private clocks = async () => new Map((await this.d.db.syncRows.where("d").equals(FILES).toArray()).map((r) => [r.id, r]));

  /** What changed here since last time: a new file, a new name, written on, or deleted. */
  async stamp(): Promise<void> {
    if (this.d.goneOnly) return;
    const { db, me } = this.d, now = this.now(), clocks = await this.clocks(), seen = new Set<string>(), puts: SyncRow[] = [];
    const live = () => [...clocks.values()].filter((c) => !c.deletedAt).map((c) => (c.keep as Keep).v); let total = live().reduce((n, v) => n + v.size, 0); this.skipped = 0; this.looked = true;
    for (const id of await db.myFiles.toCollection().primaryKeys()) {
      const f = await db.myFiles.get(id); if (!f || !SAFE.test(f.id)) continue;
      const folder = f.source === "folder"; if (folder && !this.d.folders?.has(f.link ?? "main")) continue;
      const k = KEY + f.id, c = clocks.get(k), was = c?.keep as Keep | undefined, sig = sigOf(f), link = folder ? f.link ?? "main" : undefined, ext = folder || !!f.disk?.own || !!was?.v.ext || !!was?.v.folder; seen.add(k); if (this.d.books && !ext && !c?.deletedAt) continue;
      if (c && was && was.link !== link) { c.keep = { ...was, link, ...(link ? {} : { copy: true as const }) } satisfies Keep; /* no link any more: the folder was taken off and its files stayed */ puts.push(c); }
      if (c && was?.sig === sig && (was.here || folder) && (!c.deletedAt || folder)) continue; // a folder's file deleted on the phone stays deleted there until it changes
      if (folder && !c && live().some((v) => v.name === f.name && v.courseId === f.courseId && v.size === f.size && (v.dir ?? "") === (f.dir ?? ""))) continue; // another computer with the same folder sent it
      if (f.size > MAX_FILE || total + f.size - (was && !c?.deletedAt ? was.v.size : 0) > MAX_ALL) { this.skipped++; continue; }
      const same = was && was.v.size === f.size && was.v.mod === f.lastModified && was.v.sha, sha = same || (await sha256(await read(f.blob)));
      const old: [string, number][] = [...(was?.v.was ?? []), ...(was?.v.sha && was.v.sha !== sha ? [[was.v.sha, now] as [string, number]] : [])].filter(([s]) => s !== sha);
      const v: FileRec = { name: f.name, mime: f.mime, size: f.size, courseId: f.courseId, notebookId: f.notebookId, dir: f.dir, addedAt: f.addedAt, mod: f.lastModified, edited: f.edited, paper: f.paper, sha, ...(folder ? { folder: true } : {}), ...(ext ? { ext: true } : {}), ...(old.length ? { was: old } : {}) };
      total += f.size - (was && !c?.deletedAt ? was.v.size : 0);
      const row: SyncRow = { d: FILES, id: k, hlc: tickHlc(c?.hlc, c ? now : Math.min(now, f.edited ?? f.addedAt), me), hash: sha, base: c?.base, keep: { v, sig, here: true, up: c?.deletedAt ? undefined : was?.up /* its file may be gone from the cloud */, ...(link ? { link } : was?.copy ? { copy: true as const } : {}) } satisfies Keep, dirty: 1 };
      puts.push(row); clocks.set(k, row);
    }
    for (const c of clocks.values()) {
      const was = c.keep as Keep | undefined; if (seen.has(c.id) || c.deletedAt || !was?.here) continue;
      // Of a linked folder: gone from the folder itself while it is still linked, or a copy of it that was deleted here. A folder that was taken off, or is switched off, says nothing about its files.
      if (was.v.folder && !was.copy && !(was.link && this.d.folders?.has(was.link))) continue;
      const hlc = tickHlc(c.hlc, now, me); puts.push({ ...c, hlc, deletedAt: now, deletedHlc: hlc, dirty: 1, keep: { ...was, here: false } satisfies Keep });
    }
    if (puts.length) await db.syncRows.bulkPut(puts);
  }

  private unsent = (l: Iterable<SyncRow>) => [...l].filter((c) => { const k = c.keep as Keep | undefined; return !c.deletedAt && !!k?.here && k.up !== k.v.sha && !this.mirrored(k.v); });
  /** Sends the files the list is waiting for, three at a time. They are named to the others by the next sync. */
  async send(o: { /** After each file. */ sent?: () => void; /** Throws when nothing may go up any more. */ may?: () => Promise<void> } = {}): Promise<void> {
    const { db, store, keys } = this.d, by = new Map<string, SyncRow[]>(); for (const c of this.unsent((await this.clocks()).values())) { const s = (c.keep as Keep).v.sha; by.set(s, [...(by.get(s) ?? []), c]); }
    const todo = [...by].sort((a, b) => (a[1][0].keep as Keep).v.size - (b[1][0].keep as Keep).v.size); let bad: unknown; // the small ones first: more of them show up sooner
    await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
      for (let x = todo.shift(); x && !bad; x = todo.shift()) try {
        const [sha, rows] = x; await o.may?.(); let data: Bytes | null = null;
        for (const c of rows) { const f = await db.myFiles.get(c.id.slice(KEY.length)); if (f && sigOf(f) === (c.keep as Keep).sig) { data = await read(f.blob); break; } }
        if (!data) continue; // changed or deleted since: noted next time
        await store.putOnce(blobPath(sha), await sealBlob(keys, sha, data)); this.up++;
        await db.transaction("rw", db.syncRows, async () => { for (const { id } of rows) { const c = await db.syncRows.get([FILES, id]), k = c?.keep as Keep | undefined; if (c && k?.v.sha === sha) await db.syncRows.put({ ...c, keep: { ...k, up: sha } satisfies Keep }); } });
        o.sent?.();
      } catch (e) { bad ??= e; }
    }));
    if (bad) throw bad;
  }

  async merge(remote: Recs | null, o: MergeOpts): Promise<{ out: Recs; push: boolean }> {
    await this.stamp();
    const { db, store, keys } = this.d; let clocks = await this.clocks(); const wait = this.unsent(clocks.values()), later = new Set(wait.reduce((n, c) => n + (c.keep as Keep).v.size, 0) > (this.d.inline ?? Infinity) ? wait.map((c) => c.id) : []); this.left = 0;
    if (wait.length > 1 && !later.size) { await this.send(); clocks = await this.clocks(); }
    const theirs = remote ?? {}, out: Recs = {}, now = this.now(); let push = false;
    const save = (r: SyncRow) => db.syncRows.put(r), recOf = (c: SyncRow): Rec => ({ hlc: c.hlc, v: (c.keep as Keep).v, ...(c.deletedAt ? { deletedAt: c.deletedAt, deletedHlc: c.deletedHlc } : {}) });
    const give = async (c: SyncRow) => {
      const k = c.keep as Keep, id = c.id.slice(KEY.length);
      if (!c.deletedAt && k.here && k.up !== k.v.sha) {
        const f = await db.myFiles.get(id); if (!f || sigOf(f) !== k.sig) { if (theirs[c.id]) out[c.id] = theirs[c.id]; return; } // changed this very moment: next time
        if (later.has(c.id)) { this.left++; if (theirs[c.id]) out[c.id] = theirs[c.id]; return; } // the file first, so nobody finds a name without it
        await store.putOnce(blobPath(k.v.sha), await sealBlob(keys, k.v.sha, await read(f.blob))); this.up++;
        c = { ...c, keep: { ...k, up: k.v.sha } satisfies Keep }; await save(c);
      }
      out[c.id] = recOf(c); push ||= theirs[c.id]?.hlc !== c.hlc;
    };
    const take = async (id: string, t: Rec) => {
      const c = clocks.get(id), k = c?.keep as Keep | undefined, v = t.v as FileRec, fid = id.slice(KEY.length), copy = k?.copy ? { copy: true as const } : {}; out[id] = t;
      const f = await db.myFiles.get(fid), base = { d: FILES, id, hlc: t.hlc, base: t.hlc, dirty: 0 as const, hash: v?.sha ?? "" };
      if (t.deletedAt) { if (f && f.source !== "folder") { await db.myFiles.delete(fid); this.gone++; } await save({ ...base, deletedAt: t.deletedAt, deletedHlc: t.deletedHlc, keep: { v, sig: k?.sig ?? "", here: false } satisfies Keep }); return; }
      if (!f || f.source === "folder") { await save({ ...base, keep: { v, sig: k?.sig ?? "", here: false } satisfies Keep }); return; }
      if (k?.v.sha === v.sha) { const next = { ...f, ...placed(v) }; await db.myFiles.put(next); await save({ ...base, keep: { v, sig: sigOf(next), here: true, up: v.sha, ...copy } satisfies Keep }); return; }
      const got = await this.bring(fid, v).catch(() => null); // no network for it now: the list is right, and the file follows next time
      if (!got) { out[id] = t; return; }
      const next = { ...got, ...(f.disk ? { disk: { ...f.disk, wait: true as const } } : {}) }; await db.myFiles.put(next); this.down++;
      await save({ ...base, keep: { v, sig: sigOf(next), here: true, up: v.sha, ...copy } satisfies Keep });
    };
    for (const id of new Set([...clocks.keys(), ...Object.keys(theirs)])) {
      const c = clocks.get(id), t = theirs[id] as Rec | undefined, k = c?.keep as Keep | undefined;
      if (!id.startsWith(KEY) || !SAFE.test(id.slice(KEY.length)) || (t && !valid(t))) { if (t) out[id] = t; continue; }
      if (this.mirrored((t?.v as FileRec | undefined) ?? k?.v) && this.mirrored(k?.v ?? (t?.v as FileRec))) {
        // The notebooks carry it, and here only its deletion counts: sent once, before they did.
        const f = t?.deletedAt && !c?.deletedAt ? await db.myFiles.get(id.slice(KEY.length)) : undefined, apart = this.d.goneOnly && (f?.source === "folder" || !!f?.disk?.own || !!(t?.v as FileRec | undefined)?.ext);
        // Deleted on another device, and not written on here since. Remembered here too, so a file of it left in the cloud isn't taken in.
        const goes = !c && !!t?.deletedAt && !apart && (!f || ((f.edited ?? 0) <= t.deletedAt && f.addedAt <= t.deletedAt && !(await db.pdfDrafts.where("id").equals(f.id).filter((d) => !d.done).count())));
        if (apart || (!c && !goes) || (c && !c.deletedAt && (!t?.deletedAt || (f && sigOf(f) !== k?.sig)))) { if (t) out[id] = t; continue; }
      }
      const w = verdict(c && { hlc: c.hlc, base: c.base, v: k!.v, deletedAt: c.deletedAt }, t, o.away);
      if (w === "same") { out[id] = t!; if (c!.dirty || c!.base !== t!.hlc) await save({ ...c!, base: t!.hlc, dirty: 0 }); }
      else if (w === "give") await give(c!);
      else if (w === "forget") { if (k!.here) await db.myFiles.delete(id.slice(KEY.length)); await db.syncRows.delete([FILES, id]); }
      else if (w === "take") await take(id, t!);
      else {
        const v = t!.v as FileRec, mineLater = compareHlc(c!.hlc, t!.hlc) > 0;
        if (c!.deletedAt || t!.deletedAt || k!.v.sha === v.sha) { // deleted on one side and written on the other: the file stays
          const mine = c!.deletedAt ? false : t!.deletedAt ? true : mineLater;
          if (!mine) await take(id, t!); else { const n: SyncRow = mineLater ? c! : { ...c!, hlc: tickHlc(t!.hlc, now, o.me.id), dirty: 1 }; if (t!.deletedAt) n.keep = { ...(n.keep as Keep), up: undefined } satisfies Keep; /* its file may be gone from the cloud */ await save(n); await give(n); }
        } else { // written on both: ours stays beside theirs as a file of its own, and goes up next time
          const f = await db.myFiles.get(id.slice(KEY.length));
          if (f) await db.myFiles.put({ ...f, id: crypto.randomUUID(), name: copyName(f.name, o.copyTitle, o.me.name), disk: undefined });
          await take(id, t!);
        }
      }
    }
    const left = new Set<string>();
    for (const [id, r] of Object.entries(out)) {
      const v = r.v as FileRec | undefined; if (!v?.sha) continue;
      if (r.deletedAt) { if (o.sweep?.(r) && now - r.deletedAt > KEEP_DELETED /* one line is little to keep, and a file left somewhere in the cloud stays known as deleted */) { delete out[id]; push = true; } for (const s of [v.sha, ...(v.was ?? []).map(([s]) => s)]) left.add(s); continue; }
      if (push && v.was?.some(([, at]) => now - at > OLD_FOR)) { for (const [s, at] of v.was) if (now - at > OLD_FOR) left.add(s); const was = v.was.filter(([, at]) => now - at <= OLD_FOR); out[id] = { ...r, v: { ...v, was: was.length ? was : undefined } }; }
    }
    const used = new Set(Object.values(out).filter((r) => !r.deletedAt).flatMap((r) => { const v = r.v as FileRec | undefined; return v ? [v.sha, ...(v.was ?? []).map(([s]) => s)] : []; }));
    this.listed = true; await this.note([...left].filter((s) => s !== NO_SHA), used, now); return { out, push };
  }
  /** Files nothing on the list needs any more. Taken out of the cloud a little later, when no device can still be on its way to use one, and asked for again until it worked. `-1`: done. */
  private async note(left: string[], used: Set<string>, now: number) {
    const was = ((await this.d.db.syncMeta.get(UNUSED))?.value ?? {}) as Record<string, number>, next: Record<string, number> = {};
    for (const s of new Set([...left, ...Object.keys(was).filter((s) => was[s] > 0)])) if (!used.has(s)) next[s] = was[s] ?? now;
    if (markOf(was) !== markOf(next)) await this.d.db.syncMeta.put({ key: UNUSED, value: next });
  }
  /** Only after the list was read (`merge`), so what is still on it is known. */
  async prune(): Promise<void> {
    if (!this.listed) return;
    const { db, store } = this.d, l = ((await db.syncMeta.get(UNUSED))?.value ?? {}) as Record<string, number>, due = Object.keys(l).filter((s) => l[s] > 0 && this.now() - l[s] > UNUSED_FOR).slice(0, 40); if (!due.length) return;
    for (const s of due) try { await store.remove(blobPath(s)); l[s] = -1; } catch (e) { console.warn("blob", (e as Error).message); }
    await db.syncMeta.put({ key: UNUSED, value: l });
  }
  async agreed(out: Recs): Promise<void> {
    const { db } = this.d, next: SyncRow[] = [];
    for (const c of (await this.clocks()).values()) { const r = out[c.id]; if (this.mirrored((c.keep as Keep | undefined)?.v) && !c.deletedAt && r?.hlc !== c.hlc) continue; if (!r) { if (c.deletedAt) await db.syncRows.delete([FILES, c.id]); continue; } next.push({ ...c, base: r.hlc, dirty: r.hlc === c.hlc ? 0 : 1 }); }
    await db.syncRows.bulkPut(next);
  }
  private async bring(id: string, v: FileRec): Promise<MyFile> {
    const got = await this.d.store.get(blobPath(v.sha)); if (!got) throw new Error("404");
    const data = await openBlob(this.d.keyOf, v.sha, got.bytes), { toMyFile } = await import("../notes/importFiles");
    return { ...(await toMyFile(new File([data], v.name.slice(0, 200), { type: v.mime, ...(v.mod ? { lastModified: v.mod } : {}) }), v.courseId, { id, ...placed(v) })), lastModified: v.mod };
  }
  /** Brings one file that is only in the cloud, because it was opened. */
  async open(id: string): Promise<MyFile> {
    const { db } = this.d, c = await db.syncRows.get([FILES, KEY + id]), k = c?.keep as Keep | undefined; if (!c || c.deletedAt || !k) throw new ShardCorrupt();
    const f = await this.bring(id, k.v);
    await db.transaction("rw", db.myFiles, db.syncRows, async () => { await db.myFiles.put(f); await db.syncRows.put({ ...c, keep: { v: k.v, sig: sigOf(f), here: true, up: k.v.sha, ...(k.v.folder ? { copy: true as const } : {}) } satisfies Keep }); });
    this.down++; return f;
  }
}
/** Files waiting to be taken out of the cloud (`prune`). */
export const UNUSED = "blobs.unused"; const UNUSED_FOR = 10 * 60_000, NO_SHA = "0".repeat(64);
/** Whether some wait long enough by now. */
export async function pruneDue(db: HavrutaDB, now: number) { return Object.values(((await db.syncMeta.get(UNUSED))?.value ?? {}) as Record<string, number>).some((at) => at > 0 && now - at > UNUSED_FOR); }
/** A file the notebooks carried was deleted here: a mark of it goes on the list, so no device brings it back. */
export async function bury(db: HavrutaDB, f: { id: string; title: string; size: number }, now: number) {
  if (!SAFE.test(f.id)) return; const me = ((await db.syncMeta.get("deviceId"))?.value as string | undefined) ?? "", id = KEY + f.id, c = await db.syncRows.get([FILES, id]); if (c?.deletedAt) return;
  const k = c?.keep as Keep | undefined, hlc = tickHlc(c?.hlc, now, me);
  await db.syncRows.put({ d: FILES, id, hash: "", base: c?.base, hlc, deletedAt: now, deletedHlc: hlc, dirty: 1, keep: { v: k?.v ?? { name: f.title, mime: "", size: f.size, courseId: "", addedAt: now, sha: NO_SHA }, sig: k?.sig ?? "", here: false } satisfies Keep });
}
const placed = (v: FileRec) => ({ name: v.name.slice(0, 200), courseId: v.courseId, notebookId: v.notebookId, dir: v.dir?.slice(0, 300), addedAt: v.addedAt, edited: v.edited, paper: v.paper });
const valid = (t: Rec) => { const v = t.v as FileRec | undefined; return !!v && typeof v.name === "string" && typeof v.courseId === "string" && /^[0-9a-f]{64}$/.test(v.sha) && Number.isFinite(v.size); };
const copyName = (name: string, title: (t: string, d: string) => string, dev: string) => { const m = /^(.*?)(\.[^.]+)?$/.exec(name)!; return `${title(m[1], dev)}${m[2] ?? ""}`; };

/** Files of the student's other devices that are not on this one yet. */
/** `all`: the rows, when they were read already. */
export async function farFiles(db: HavrutaDB, all?: SyncRow[]): Promise<(FileRec & { id: string })[]> {
  const rows = (all ?? (await db.syncRows.where("d").equals(FILES).toArray())).filter((c) => !c.deletedAt && !(c.keep as Keep).here); if (!rows.length) return []; const have = new Set(await db.myFiles.toCollection().primaryKeys());
  const folder = new Set((await db.myFiles.where("courseId").anyOf([...new Set(rows.map((c) => (c.keep as Keep).v.courseId))]).filter((f) => f.source === "folder").toArray()).map((f) => `${f.courseId}|${f.name}|${f.size}`));
  return rows.map((c) => ({ ...(c.keep as Keep).v, id: c.id.slice(KEY.length) })).filter((v) => !have.has(v.id) && !(v.folder && folder.has(`${v.courseId}|${v.name}|${v.size}`)));
}
/** Takes files off this device that are safe in the cloud as they are here (an office computer keeps none that isn't open). Their place in the list stays. */
export async function letGo(db: HavrutaDB, open: (id: string) => boolean = () => false): Promise<number> {
  return db.transaction("rw", db.myFiles, db.syncRows, async () => {
    let n = 0;
    for (const c of await db.syncRows.where("d").equals(FILES).toArray()) {
      const k = c.keep as Keep, id = c.id.slice(KEY.length); if (c.dirty || c.deletedAt || !k.here || k.up !== k.v.sha || open(id)) continue;
      const f = await db.myFiles.get(id); if (!f || f.source === "folder" || sigOf(f) !== k.sig) continue;
      await db.syncRows.put({ ...c, keep: { ...k, here: false } satisfies Keep }); await db.myFiles.delete(id); n++;
    }
    return n;
  });
}
