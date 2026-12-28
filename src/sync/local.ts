/**
 * This device's side of the sync: noticing what changed (by comparing with what was here last time, so no screen has to
 * report anything), and joining a shard from the cloud into the database in one transaction. Every function takes the
 * database it works on, so the tests can run five devices beside each other.
 */
import type { HavrutaDB, KV, SyncRow } from "../db/db";
import type { Flashcard } from "../db/db";
import { settingsOf, type Prefs } from "../flashcards/store";
import type { ReviewLog } from "../flashcards/fsrs";
import type { Note } from "../notes/notes";
import { compareHlc, laterHlc, tickHlc, unpackHlc } from "./hlc";
import { clashKey, isRules, joinCards, joinKV, joinNotes, markOf, mergeLive, verdict, type Mine, type Rec, type Recs, type RulesClash, type Who } from "./merge";
import { FILES, isNoteShard, LIVE, NOTE, NOTES, ORDER, SHARDS, specsOf, tableOf, VAULT, type Ctx, type Spec } from "./tables";

const SECRETS: Spec = { t: "kv", at: () => 0 };
/** Each device signs in to the cloud by itself, so signing one out never disconnects another; the owner's key never leaves its device. */
const ownSecret = (name: string) => /^(admin-|cloud:)/.test(name);

interface Row { spec: Spec; row: unknown; /** Here, but not for the other devices. */ held?: true }
const plain = (spec: Spec, row: unknown) => markOf(spec.clean ? spec.clean(row) : row);
const keyOf = (spec: Spec, row: { id: string }) => `${spec.t}:${spec.id ? spec.id(row) : row.id}`;
const idIn = (key: string) => key.slice(key.indexOf(":") + 1);

async function readRows(db: HavrutaDB, d: string): Promise<{ rows: Map<string, Row>; ctx: Ctx }> {
  const rows = new Map<string, Row>(), ctx: Ctx = { read: new Map(), viaExt: new Set() };
  if (d === VAULT) {
    for (const [name, v] of Object.entries(((await db.kv.get("vault.secrets"))?.value ?? {}) as Record<string, unknown>)) if (!ownSecret(name)) rows.set(`secret:${name}`, { spec: SECRETS, row: v });
    return { rows, ctx };
  }
  if (d === "courses" || d === "grades") {
    for (const c of await db.courses.toArray()) ctx.read.set(c.id, c.lastSync);
    for (const a of await db.accounts.toArray()) if (a.authMode === "extension-session") ctx.viaExt.add(a.id);
  }
  if (isNoteShard(d)) { const n = await db.notes.get(d.slice(NOTES.length)); if (n) rows.set(keyOf(NOTE, n), { spec: NOTE, row: n }); return { rows, ctx }; }
  for (const spec of specsOf(d)) for (const row of await tableOf(db, spec).toArray()) rows.set(keyOf(spec, row), { spec, row, ...(spec.take && !spec.take(row, ctx) ? { held: true as const } : {}) });
  return { rows, ctx };
}

/** Compares a shard's rows with their clocks. What changed gets a new stamp, what is gone becomes a mark of deletion. Inside a transaction. */
async function scan(db: HavrutaDB, d: string, me: string, now: number) {
  const { rows, ctx } = await readRows(db, d), clocks = new Map((await db.syncRows.where("d").equals(d).toArray()).map((r) => [r.id, r]));
  const known = isNoteShard(d) || !!(await db.syncMeta.get(`init.${d}`)), mine = new Map<string, Mine>(), changed: SyncRow[] = [];
  const set = (r: SyncRow) => { clocks.set(r.id, r); changed.push(r); };
  if (!known) {
    // Deleted here before this device ever synced this way (db.ts, addTombstone).
    for (const spec of SHARDS[d] ?? []) if (["accounts", "groups", "courses", "flashcards"].includes(spec.t)) {
      const gone = ((await db.kv.get(`deleted.${spec.t}`))?.value ?? {}) as Record<string, number>;
      for (const [id, at] of Object.entries(gone)) { const k = `${spec.t}:${id}`; if (!rows.has(k) && !clocks.has(k)) { const hlc = tickHlc(null, at, me); set({ d, id: k, hlc, hash: "", deletedAt: at, deletedHlc: hlc, dirty: 1 }); } }
    }
    await db.syncMeta.put({ key: `init.${d}`, value: now });
  }
  let firstLog = Infinity;
  for (const [id, { spec, row, held }] of rows) {
    const was = clocks.get(id);
    if (spec.t === "reviewLogs") firstLog = Math.min(firstLog, (row as ReviewLog).at);
    if (held) { if (was) mine.set(id, { hlc: was.hlc, base: was.base }); continue; }
    const hash = plain(spec, row);
    let at = was;
    if (!was || was.hash !== hash || was.deletedAt) {
      const said = Math.min(spec.at(row, ctx) || (known ? now : 1), now);
      at = { d, id, hlc: tickHlc(was?.hlc, said, me), hash, base: was?.base, keep: was?.keep, dirty: 1 }; set(at);
    }
    mine.set(id, { hlc: at!.hlc, base: at!.base, keep: at!.keep, v: row });
  }
  for (const c of [...clocks.values()]) if (!rows.has(c.id)) {
    if (c.deletedAt) { mine.set(c.id, { hlc: c.hlc, base: c.base, deletedAt: c.deletedAt, deletedHlc: c.deletedHlc }); continue; }
    const spec = d === VAULT ? SECRETS : specsOf(d).find((s) => c.id.startsWith(`${s.t}:`));
    // The log of answers drops its oldest ones; one missing from the middle was taken back by the student.
    if (spec?.forget || (spec?.t === "reviewLogs" && unpackHlc(c.hlc).ts <= firstLog)) { if (c.dirty) set({ ...c, dirty: 0 }); mine.set(c.id, { hlc: c.hlc, base: c.base }); continue; }
    const hlc = tickHlc(c.hlc, now, me);
    set({ ...c, hlc, hash: "", deletedAt: now, deletedHlc: hlc, dirty: 1 }); mine.set(c.id, { hlc, base: c.base, keep: c.keep, deletedAt: now, deletedHlc: hlc });
  }
  if (changed.length) await db.syncRows.bulkPut([...new Map(changed.map((r) => [r.id, r])).values()]);
  return { rows, mine, clocks };
}

const tablesOf = (db: HavrutaDB, d: string) => [...new Set([db.kv, db.courses, db.accounts, db.reviewLogs, db.notes, db.syncRows, db.syncMeta, ...specsOf(d).map((s) => tableOf(db, s))])];

/** Gives new changes their stamps, also with no network: a change counts from when it was made, not from when it was sent. */
export const stampShard = (db: HavrutaDB, d: string, me: string, now: number) => db.transaction("rw", tablesOf(db, d), async () => { await scan(db, d, me, now); });
export async function stampAll(db: HavrutaDB, me: string, now: number) {
  for (const d of [VAULT, ...Object.keys(SHARDS)]) await stampShard(db, d, me, now);
  await stampNotes(db, me, now);
}
/** All notes in one look: only one that changed is opened again. */
export async function stampNotes(db: HavrutaDB, me: string, now: number) {
  const clocks = new Map((await db.syncRows.where("d").startsWith(NOTES).toArray()).map((r) => [r.d, r])), seen = new Set<string>(), look: string[] = [];
  await db.notes.each((n) => { const d = NOTES + n.id, c = clocks.get(d); seen.add(d); if (c ? c.hash !== plain(NOTE, n) : !n.deleted) look.push(d); });
  for (const [d, c] of clocks) if (!seen.has(d) && !c.deletedAt) look.push(d);
  for (const d of look) await stampShard(db, d, me, now);
}
/** Shards with something the cloud doesn't have yet. */
export async function dirtyShards(db: HavrutaDB): Promise<string[]> {
  const out = new Set((await db.syncRows.where("dirty").equals(1).toArray()).map((r) => r.d));
  if ((await db.syncMeta.get("live.dirty"))?.value) out.add(LIVE);
  return [...ORDER.filter((d) => out.has(d)), ...[...out].filter((d) => !ORDER.includes(d))];
}

export interface MergeOpts {
  me: Who; now: number; nameOf: (dev: string) => string;
  /** The title of the copy that is kept when a note was written on two devices. */ copyTitle: (title: string, device: string) => string;
  /** Away so long that marks of deletion were swept meanwhile. */ away?: { swept: number };
  /** Every device knows of this deletion. */ sweep?: (r: Rec) => boolean;
}
export interface Merged { out: Recs; push: boolean; took: number; clashes: number; /** The clock of the newest mark of deletion that was swept now. */ swept: number }

export async function mergeShard(db: HavrutaDB, d: string, remote: Recs | null, o: MergeOpts): Promise<Merged> {
  if (d === LIVE) return mergeLiveShard(db, remote);
  return db.transaction("rw", tablesOf(db, d), async () => {
    const { rows, mine, clocks } = await scan(db, d, o.me.id, o.now), out: Recs = {}, puts = new Map<Spec, unknown[]>(), dels = new Map<Spec, string[]>(), saved: SyncRow[] = [];
    const add = <T>(m: Map<Spec, T[]>, s: Spec, x: T) => { const l = m.get(s); if (l) l.push(x); else m.set(s, [x]); };
    const r: Merged = { out, push: false, took: 0, clashes: 0, swept: 0 }, theirs = remote ?? {}, prefs = d === "flashcards" ? settingsOf(((await db.kv.get("cards.fsrs"))?.value ?? {}) as Prefs) : null;
    const specOf = (id: string) => (d === VAULT ? SECRETS : specsOf(d).find((s) => id.startsWith(`${s.t}:`)));
    const give = (id: string, m: Mine) => {
      if (m.v === undefined && !m.deletedAt) { if (theirs[id]) out[id] = theirs[id]; return; } // it stays here, or was swept here
      out[id] = m.deletedAt ? { hlc: m.hlc, deletedAt: m.deletedAt, deletedHlc: m.deletedHlc } : { hlc: m.hlc, v: m.v };
      if (theirs[id]?.hlc !== m.hlc) r.push = true;
    };
    /** Writes `row` here, agreeing with the cloud on `t`. With `hlc`: it says more than the cloud does, and goes up. */
    const put = (id: string, spec: Spec, t: Rec, row: unknown, hlc = t.hlc) => {
      add(puts, spec, d === VAULT ? [idIn(id), row] : row); r.took++;
      saved.push({ d, id, hlc, hash: plain(spec, row), base: t.hlc, keep: t.v === undefined ? undefined : spec.keep?.(t.v), dirty: hlc === t.hlc ? 0 : 1 });
      out[id] = hlc === t.hlc ? t : { hlc, v: row }; if (hlc !== t.hlc) r.push = true;
    };
    const take = (id: string, spec: Spec, t: Rec) => {
      const here = rows.get(id);
      if (t.deletedAt || t.v === undefined) {
        out[id] = t; saved.push({ d, id, hlc: t.hlc, hash: "", base: t.hlc, deletedAt: t.deletedAt ?? o.now, deletedHlc: t.deletedHlc ?? t.hlc, dirty: 0 });
        if (here) { add(dels, spec, idIn(id)); r.took++; } return;
      }
      const row = here && spec.join ? spec.join(here.row, t.v) : !here && spec.t === "accounts" ? spec.join!(undefined, t.v) : t.v;
      put(id, spec, t, row, spec.back && plain(spec, row) !== plain(spec, t.v) ? tickHlc(laterHlc(t.hlc, mine.get(id)?.hlc ?? t.hlc), o.now, o.me.id) : t.hlc);
    };
    const both = (id: string, spec: Spec, m: Mine, t: Rec) => {
      const mineLater = compareHlc(m.hlc, t.hlc) > 0, lww = () => (mineLater ? (give(id, m), agree(id, t)) : take(id, spec, t));
      const joined = (row: unknown) => { const p = plain(spec, row); if (t.v !== undefined && p === plain(spec, t.v)) take(id, spec, t); else put(id, spec, t, row, tickHlc(laterHlc(m.hlc, t.hlc), o.now, o.me.id)); };
      if (spec.t === "notes") {
        const j = joinNotes(m, t, o.me, o.nameOf, o.copyTitle, o.now);
        if (j.kind === "joined") return joined(j.note);
        const stays = j.kind === "clash" ? j.keep : j.kind;
        if (j.kind === "clash") { add(puts, NOTE, j.copy); r.clashes++; }
        if (stays === "theirs") return take(id, spec, t);
        if (mineLater) { give(id, m); return agree(id, t); }
        return put(id, spec, t, m.v, tickHlc(t.hlc, o.now, o.me.id)); // written here, deleted there a moment later: it stays
      }
      if (m.v === undefined || t.v === undefined) return lww();
      if (spec.t === "flashcards") return joined(joinCards(m, t, logs, prefs!));
      if (spec.t === "kv" && d !== VAULT) {
        const a = m.v as KV, b = t.v as KV;
        if (plain(spec, a) === plain(spec, b)) return lww();
        if (isRules(a.key)) {
          const lost = mineLater ? b : a, clash: RulesClash = { key: a.key, value: lost.value, deviceName: mineLater ? o.nameOf(unpackHlc(t.hlc).dev) : o.me.name, at: o.now };
          add(puts, spec, { key: clashKey(a.key), value: clash, updatedAt: o.now }); r.clashes++; return lww();
        }
        const v = joinKV(a, b, mineLater, (side, key) => (side === "mine" ? mine.get(`kv:${key}`)?.v : theirs[`kv:${key}`]?.v) as KV | undefined);
        return joined({ key: a.key, value: v, updatedAt: Math.max(a.updatedAt, b.updatedAt) });
      }
      if (spec.back && spec.join) return joined(spec.join(m.v, t.v));
      lww();
    };
    /** Ours stays, but the cloud's version was seen. */
    const agree = (id: string, t: Rec) => { const c = clocks.get(id); if (c) saved.push({ ...c, base: t.hlc, keep: t.v === undefined ? c.keep : specOf(id)?.keep?.(t.v), dirty: 1 }); };
    // Answers from both devices, before the cards are counted from them.
    const logs: ReviewLog[] = d === "flashcards" ? [...new Map([...[...mine].map(([id, m]) => [id, m.v] as const), ...Object.entries(theirs).filter(([id]) => !mine.get(id)?.deletedAt).map(([id, t]) => [id, t.v] as const)].filter(([id, v]) => id.startsWith("reviewLogs:") && v)).values()] as ReviewLog[] : [];

    for (const id of new Set([...mine.keys(), ...Object.keys(theirs)])) {
      const m = mine.get(id), t = theirs[id] as Rec | undefined, spec = specOf(id);
      if (!spec || (d === VAULT && ownSecret(idIn(id)))) { if (t) out[id] = t; continue; } // from a newer version of the app: carried along untouched
      const w = verdict(m, t, o.away);
      if (w === "same") { out[id] = t!; const c = clocks.get(id); if (c && (c.dirty || c.base !== t!.hlc)) saved.push({ ...c, base: t!.hlc, keep: t!.v === undefined ? undefined : spec.keep?.(t!.v), dirty: 0 }); }
      else if (w === "give") give(id, m!);
      else if (w === "take") take(id, spec, t!);
      else if (w === "forget") { if (rows.has(id)) { add(dels, spec, idIn(id)); r.took++; } await db.syncRows.delete([d, id]); }
      else both(id, spec, m!, t!);
    }
    if (d === VAULT) {
      if (puts.size || dels.size) {
        const row = await db.kv.get("vault.secrets"), s = { ...((row?.value ?? {}) as Record<string, unknown>) };
        for (const [name, v] of (puts.get(SECRETS) ?? []) as [string, unknown][]) s[name] = v;
        for (const name of dels.get(SECRETS) ?? []) delete s[name];
        await db.kv.put({ key: "vault.secrets", value: s, updatedAt: o.now });
      }
    } else {
      for (const [spec, l] of puts) await tableOf(db, spec).bulkPut(l);
      for (const [spec, l] of dels) await tableOf(db, spec).bulkDelete(l);
    }
    if (saved.length) await db.syncRows.bulkPut([...new Map(saved.map((x) => [x.id, x])).values()]);
    if (r.push && o.sweep) for (const [id, x] of Object.entries(out)) if (x.deletedAt && o.sweep(x)) { delete out[id]; r.swept = Math.max(r.swept, unpackHlc(x.hlc).ts); }
    return r;
  });
}

/** The cloud took `out`: what is still the same here is no longer waiting. */
export async function agreed(db: HavrutaDB, d: string, out: Recs): Promise<void> {
  if (d === LIVE) return db.transaction("rw", db.syncMeta, async () => { const all = await liveRecs(db); if (Object.entries(all).every(([id, r]) => out[id]?.hlc === r.hlc)) await db.syncMeta.put({ key: "live.dirty", value: false }); });
  await db.transaction("rw", db.syncRows, async () => {
    const next: SyncRow[] = [], drop: [string, string][] = [];
    for (const c of await db.syncRows.where("d").equals(d).toArray()) {
      const r = out[c.id];
      if (!r) { if (c.deletedAt) drop.push([d, c.id]); continue; }
      if (c.base !== r.hlc || c.dirty) next.push({ ...c, base: r.hlc, keep: r.v === undefined ? undefined : isNoteShard(d) || d !== VAULT ? specsOf(d).find((s) => c.id.startsWith(`${s.t}:`))?.keep?.(r.v as Note & Flashcard) : undefined, dirty: c.hlc === r.hlc ? 0 : 1 });
    }
    if (next.length) await db.syncRows.bulkPut(next); if (drop.length) await db.syncRows.bulkDelete(drop);
  });
}

/** How many changes wait to go up. What the student chose to keep here (the keys, the files) isn't waiting for anything. */
export async function waitingCount(db: HavrutaDB): Promise<number> {
  const on = async (key: string, none: boolean) => ((await db.kv.get(key))?.value as boolean | undefined) ?? none, [keys, files] = await Promise.all([on("settings.syncVault", true), on("settings.syncFiles", false)]);
  return db.syncRows.where("dirty").equals(1).filter((r) => (r.d !== VAULT || keys) && (r.d !== FILES || files)).count();
}

/** The student's files on their way to the cloud: how many of this device's are there already. */
export async function filesOnWay(db: HavrutaDB): Promise<{ done: number; total: number } | null> {
  if (!((await db.kv.get("settings.syncFiles"))?.value)) return null;
  const l = (await db.syncRows.where("d").equals(FILES).toArray()).filter((r) => !r.deletedAt).map((r) => r.keep as { here?: boolean; up?: string; v?: { sha: string } } | undefined).filter((k) => k?.here), done = l.filter((k) => k!.up === k!.v?.sha).length;
  return done < l.length ? { done, total: l.length } : null;
}

/* ---------- Live ---------- */

const LIVE_ROW = "live:";
export async function liveRecs(db: HavrutaDB): Promise<Recs> { return Object.fromEntries((await db.syncMeta.where("key").startsWith(LIVE_ROW).toArray()).map((r) => [r.key.slice(LIVE_ROW.length), r.value as Rec])); }
/** Notes something live, after everything this device has seen of it. */
export const putLive = (db: HavrutaDB, id: string, v: unknown, me: string, now: number) => db.transaction("rw", db.syncMeta, async () => {
  const was = (await db.syncMeta.get(LIVE_ROW + id))?.value as Rec | undefined, rec: Rec = { hlc: tickHlc(was?.hlc, now, me), v };
  await db.syncMeta.bulkPut([{ key: LIVE_ROW + id, value: rec }, { key: "live.dirty", value: true }]); return rec;
});
const MAX_PDFS = 200;
const mergeLiveShard = (db: HavrutaDB, remote: Recs | null): Promise<Merged> => db.transaction("rw", db.syncMeta, async () => {
  const mine = await liveRecs(db), all = mergeLive(mine, remote ?? {});
  const pdfs = Object.keys(all).filter((k) => k.startsWith("pdf:")).sort((a, b) => compareHlc(all[b].hlc, all[a].hlc)); for (const k of pdfs.slice(MAX_PDFS)) delete all[k];
  const news = Object.entries(all).filter(([id, r]) => mine[id]?.hlc !== r.hlc);
  await db.syncMeta.bulkPut(news.map(([id, r]) => ({ key: LIVE_ROW + id, value: r }))); await db.syncMeta.bulkDelete(Object.keys(mine).filter((id) => !all[id]).map((id) => LIVE_ROW + id));
  const push = Object.entries(all).some(([id, r]) => remote?.[id]?.hlc !== r.hlc); if (!push) await db.syncMeta.put({ key: "live.dirty", value: false });
  return { out: all, push, took: news.length, clashes: 0, swept: 0 };
});
