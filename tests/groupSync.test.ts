import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { (globalThis as { WebSocket?: unknown }).WebSocket = class { close() {} send() {} }; }); // no real relays
import { finalizeEvent, generateSecretKey, getPublicKey, type Event } from "nostr-tools";
import { db, type Group } from "../src/db/db";
import * as nostr from "../src/social/nostr";
import { groupMembers, PAGE, readAll, rekeyContent, removeMembers, toResend } from "../src/social/groupSync";
import { joinGroup, mergeGroup } from "../src/social/groups";
import { b64 } from "../src/crypto/vault";
import { boardParts, readBoardEvent } from "../src/social/boardKeep";
import { deflate } from "../src/share/codec";

let me = generateSecretKey();
vi.mock("../src/crypto/vault", async (orig) => {
  const m = await orig<typeof import("../src/crypto/vault")>();
  return { ...m, vault: { ...m.vault, get: async () => [...me].map((b) => b.toString(16).padStart(2, "0")).join(""), set: async () => {} } };
});
vi.mock("../src/sync/outbox", async (orig) => ({ ...(await orig<object>()), enqueue: async () => {} })); // nothing leaves the test
const key = () => b64.encode(crypto.getRandomValues(new Uint8Array(32)));
const person = () => { const sk = generateSecretKey(); return { sk, pk: getPublicKey(sk) }; };
const group = (x: Partial<Group> = {}): Group => ({ id: "g1", name: "G", courseHash: "h", key: key(), createdAt: 1, ...x });
const post = async (sk: Uint8Array, k: string, body: string, at: number, tag = "discussion", raw?: string) =>
  finalizeEvent({ kind: 1, created_at: at, tags: [["t", "havruta-v1"], ["r", "h"], ["g", "g1"], ["k", tag]], content: await nostr.encryptForGroup(k, raw ?? JSON.stringify({ body, kind: "discussion", name: "N" })) }, sk);
const bodies = async () => (await db.posts.toArray()).map((p) => p.body).sort();

beforeEach(async () => { await db.delete(); await db.open(); });

describe("a group's history", () => {
  it("reads page after page, also when many messages share one second", async () => {
    const all = Array.from({ length: 1201 }, (_, i) => ({ id: String(i), created_at: 5000 - Math.floor(i / 7) })) as Event[];
    const got = await readAll(async (_r, f) => all.filter((e) => !f.until || e.created_at <= f.until).slice(0, f.limit), "r", "g1");
    expect(got).toHaveLength(1201); expect(PAGE).toBe(500);
  });
  it("sends back what fewer than two answering relays hold", () => {
    const ev = (id: string, at: number) => ({ id, created_at: at }) as Event;
    const mine = [ev("lost", 1), ev("one", 2), ev("two", 3)], counts = new Map([["one", 1], ["two", 2]]);
    expect(toResend(mine, counts, 4).map((e) => e.id)).toEqual(["one", "lost"]);
    expect(toResend(mine, counts, 1).map((e) => e.id)).toEqual(["lost"]);
  });
});

describe("taking a member out", () => {
  const owner = person(), stays = person(), out = person();
  it("the one who stays gets the new key and still reads old messages; the other gets neither", async () => {
    const g = group({ owner: owner.pk }), next = key();
    const old = await post(stays.sk, g.key, "old", 100), rekey = await post(owner.sk, g.key, "", 200, "rekey", rekeyContent(next, [owner.pk, stays.pk], [out.pk], owner.sk));
    const fresh = await post(owner.sk, next, "fresh", 300), late = await post(out.sk, g.key, "late", 400);
    for (const [who, want] of [[stays, ["fresh", "old"]], [out, ["old"]]] as const) {
      me = who.sk; await db.delete(); await db.open(); await db.groups.put(g);
      for (const e of [old, rekey, fresh, late]) await nostr.ingest(e, who.pk);
      const now = (await db.groups.get("g1"))!;
      if (who === stays) { expect(now).toMatchObject({ key: next, keyAt: 200, removed: [out.pk] }); expect(now.lost).toBeFalsy(); expect(await bodies()).toEqual(want); }
      else { expect(now.lost).toBe(true); expect(now.key).toBe(g.key); expect(await bodies()).not.toContain("fresh"); }
    }
  });
  it("only the group's creator can change the key", async () => {
    me = stays.sk; const g = group({ owner: owner.pk }); await db.groups.put(g);
    await nostr.ingest(await post(out.sk, g.key, "", 200, "rekey", rekeyContent(key(), [stays.pk], [owner.pk], out.sk)), stays.pk);
    expect((await db.groups.get("g1"))!.key).toBe(g.key);
    await expect(removeMembers(g, [out.pk])).rejects.toThrow("NOT_OWNER");
  });
  it("the creator's own device moves on, and the list no longer shows them", async () => {
    me = owner.sk; const g = group({ owner: owner.pk }); await db.groups.put(g);
    await nostr.ingest(await post(stays.sk, g.key, "", 50, "member", JSON.stringify({ name: "Stay" })), owner.pk);
    await nostr.ingest(await post(out.sk, g.key, "hi", 60), owner.pk);
    expect((await groupMembers(g)).map((m) => m.pk).sort()).toEqual([stays.pk, out.pk].sort());
    await removeMembers(g, [out.pk]);
    const now = (await db.groups.get("g1"))!;
    expect(now.key).not.toBe(g.key); expect(now.oldKeys).toEqual([g.key]);
    expect((await groupMembers(now)).map((m) => m.pk)).toEqual([stays.pk]);
    await expect(removeMembers({ ...now, open: true }, [stays.pk])).rejects.toThrow("OPEN_GROUP");
  });
  it("two devices of one person are one member, whatever the order they said so", async () => {
    me = owner.sk; const g = group({ owner: owner.pk }); await db.groups.put(g);
    const say = async (dev: string, at: number) => nostr.ingest(await post(stays.sk, g.key, "", at, "member", JSON.stringify({ name: "S", dev })), owner.pk);
    await say("phone", 60); await say("pc", 50); await say("phone", 70);
    expect(await groupMembers(g)).toEqual([{ pk: stays.pk, name: "S", at: 70, devs: ["phone", "pc"] }]);
  });
  it("someone taken out and invited again is back in the list", async () => {
    me = owner.sk; const g = group({ owner: owner.pk }); await db.groups.put(g);
    await nostr.ingest(await post(out.sk, g.key, "", 50, "member", JSON.stringify({ name: "O" })), owner.pk);
    await removeMembers(g, [out.pk]);
    const now = (await db.groups.get("g1"))!;
    await nostr.ingest(await post(out.sk, now.key, "", now.keyAt! + 5, "member", JSON.stringify({ name: "O" })), owner.pk);
    expect((await groupMembers((await db.groups.get("g1"))!)).map((m) => m.pk)).toContain(out.pk);
  });
  it("a new link mends a lost group, an old link does not take the key back, and devices merge to the later key", async () => {
    const a = group({ owner: owner.pk }), b = { ...a, key: key(), keyAt: 200 };
    await db.groups.put({ ...a, lost: true }); await joinGroup(b);
    let now = (await db.groups.get("g1"))!;
    expect(now).toMatchObject({ key: b.key, keyAt: 200, oldKeys: [a.key] }); expect(now.lost).toBeUndefined();
    await joinGroup(a); now = (await db.groups.get("g1"))!; expect(now.key).toBe(b.key);
    for (const m of [mergeGroup(a, now), mergeGroup(now, a)]) expect(m).toMatchObject({ key: b.key, oldKeys: [a.key] });
  });
});

describe("the kept whiteboard", () => {
  it("leaves pictures out, and opens only with the group's key", async () => {
    const el = (id: string, kind: string) => ({ id, kind, x: 0, y: 0, w: 5, h: 5, c: 0, z: 1, by: { id: "", name: "", color: "#64748b" }, at: 1, up: 1 });
    const parts = boardParts({ els: { a: el("a", "rect"), b: el("b", "image") }, dead: {}, clearedAt: 0 } as never);
    expect(parts.flatMap((p) => p.els as { id: string }[]).map((e) => e.id)).toEqual(["a"]);
    const o = person(), g = group();
    const ev = finalizeEvent({ kind: 30078, created_at: 9, tags: [["d", "x"], ["g", "g1"], ["k", "board"]], content: await nostr.encryptForGroup(g.key, await deflate(JSON.stringify(parts[0]))) }, o.sk);
    expect((await readBoardEvent(ev, g))!.els).toHaveLength(1);
    expect(await readBoardEvent(ev, group())).toBeNull();
    // Taken out: what they write with the earlier key no longer counts; invited again, they have the new one.
    expect(await readBoardEvent(ev, { ...g, key: group().key, oldKeys: [g.key], removed: [o.pk] })).toBeNull();
    expect(await readBoardEvent(ev, { ...g, removed: [o.pk] })).not.toBeNull();
  });
});
