/**
 * "Something changed": a short live message between the student's own open devices, so a change shows within a second or
 * two instead of at the next look in the cloud. It goes through the relays the app uses anyway, as an ephemeral event
 * (relays pass it on and keep nothing), signed by a key only the vault can make and sealed with another. All it says is
 * which shard, or which device was removed. A network that blocks relays loses nothing but the speed.
 */
import { finalizeEvent, getPublicKey, type Event } from "nostr-tools";
import type { Result } from "./engine";
import { openPing, sealPing, type Keys } from "./seal";

export const PING_KIND = 24817;
export interface Ping { type: "shard" | "revoke"; /** None: several changed, look at the manifest. */ shard?: string; rev?: number; deviceId: string; targetDeviceId?: string; ts: number }
/** Words in place of a shard: the notebooks and PDFs that are real files in the cloud, and the list of devices. */
export const BOOKS = "books", LIST = "manifest";
export interface Wire { publish(ev: Event): void | Promise<unknown>; subscribe(filter: { kinds: number[]; authors: string[] }, on: (ev: Event) => void): () => void }

/** The app's own connections. Nothing here throws or warns: without relays the cloud is looked at instead. */
export async function relayWire(): Promise<Wire | null> {
  const { getPool, relays } = await import("../social/nostr"), l = await relays(); if (!l.length) return null;
  return {
    publish: (ev) => { try { for (const p of getPool().publish(l, ev)) p.catch(() => {}); } catch { /* no network */ } },
    subscribe: (filter, on) => { try { const s = getPool().subscribeMany(l, filter, { onevent: on }); return () => { try { s.close(); } catch { /* closed already */ } }; } catch { return () => {}; } },
  };
}

const clean = (p: Ping): Ping => ({ type: p.type, ...(p.shard ? { shard: p.shard } : {}), ...(p.rev ? { rev: p.rev } : {}), deviceId: p.deviceId, ...(p.targetDeviceId ? { targetDeviceId: p.targetDeviceId } : {}), ts: p.ts });
export async function ping(w: Wire, keys: Keys, p: Ping): Promise<void> {
  try { await w.publish(finalizeEvent({ kind: PING_KIND, created_at: Math.floor(Date.now() / 1000), tags: [], content: await sealPing(keys, clean(p)) }, keys.pingSk)); } catch { /* the others will see it in the cloud */ }
}
/** Hears the other devices. Returns a stop function. */
export function listen(w: Wire, keys: Keys, me: string, on: (p: Ping) => void): () => void {
  const pk = getPublicKey(keys.pingSk), seen = new Set<string>(); let up = true;
  const stop = w.subscribe({ kinds: [PING_KIND], authors: [pk] }, (ev) => {
    if (!up || ev.pubkey !== pk || ev.kind !== PING_KIND || seen.has(ev.id)) return; // the same one comes from several relays
    seen.add(ev.id); if (seen.size > 500) seen.clear();
    void openPing<Ping>(keys, ev.content).then((p) => { if (up && p && (p.type === "shard" || p.type === "revoke") && typeof p.deviceId === "string" && p.deviceId !== me) on(p); });
  });
  return () => { up = false; stop(); };
}
/** After a sync: what was written, one message each, or one for all when there is a lot. */
export async function announce(w: Wire, keys: Keys, me: string, r: Pick<Result, "pushed" | "manifest" | "list">, now = Date.now()) {
  if (r.list === "new" || r.pushed.length > 3) return ping(w, keys, { type: "shard", deviceId: me, ts: now });
  for (const shard of r.pushed) await ping(w, keys, { type: "shard", shard, rev: r.manifest.shards[shard]?.rev, deviceId: me, ts: now });
  if (r.list) await ping(w, keys, { type: "shard", shard: LIST, deviceId: me, ts: now });
}
