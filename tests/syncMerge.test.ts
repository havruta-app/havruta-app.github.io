import { describe, expect, it } from "vitest";
import { packHlc } from "../src/sync/hlc";
import { joinKV, joinNotes, markOf, mergeLive, verdict } from "../src/sync/merge";
import { everyoneKnows, emptyManifest, mergeManifest, readManifest, type DeviceRow } from "../src/sync/manifest";
import { makeKeys, openBlob, openPing, openShard, readHead, sealBlob, sealPing, sealShard, sha256, ShardCorrupt, ShardNewer, WrongKey } from "../src/sync/seal";
import type { Note } from "../src/notes/notes";

const h = (ts: number, dev = "a") => packHlc({ ts, n: 0, dev }), kv = (key: string, value: unknown, updatedAt = 1) => ({ key, value, updatedAt });
describe("what to do with one record", () => {
  it("knows who changed it since both agreed", () => {
    const base = h(5);
    expect(verdict({ hlc: base, base }, { hlc: base })).toBe("same");
    expect(verdict({ hlc: base, base }, { hlc: h(6, "b") })).toBe("take");
    expect(verdict({ hlc: h(7), base }, { hlc: base })).toBe("give");
    expect(verdict({ hlc: h(7), base }, { hlc: h(6, "b") })).toBe("both");
    expect(verdict({ hlc: h(6), base: h(6) }, { hlc: base })).toBe("give"); // the cloud lost a write
    expect(verdict(undefined, { hlc: base })).toBe("take"); expect(verdict({ hlc: base, base }, undefined)).toBe("give");
    expect(verdict({ hlc: base, base }, undefined, { swept: 9 })).toBe("forget"); expect(verdict({ hlc: h(7), base }, undefined, { swept: 9 })).toBe("give");
  });
  it("a mark doesn't depend on the order of keys, and tells texts apart", () => { expect(markOf({ a: 1, b: 2 })).toBe(markOf({ b: 2, a: 1 })); expect(markOf("א")).not.toBe(markOf("ב")); });
});
describe("settings", () => {
  const row = () => undefined;
  it("deferrals from both devices stay, each by its own time", () => {
    expect(joinKV(kv("private.dueOverrides", { a: { due: 1, updatedAt: 1 }, b: { due: 2, updatedAt: 5 } }), kv("private.dueOverrides", { b: { due: 9, updatedAt: 3 }, c: { due: 3, updatedAt: 4 } }), true, row)).toEqual({ a: { due: 1, updatedAt: 1 }, b: { due: 2, updatedAt: 5 }, c: { due: 3, updatedAt: 4 } });
  });
  it("grades typed by hand are joined; a course's rules never are", () => {
    expect(joinKV(kv("grades.manual", { a: 90 }), kv("grades.manual", { b: 80 }), true, row)).toEqual({ a: 90, b: 80 });
    expect(joinKV(kv("grades.scheme.c", { exam: 70, shield: true }), kv("grades.scheme.c", { hw: 30 }), false, row)).toEqual({ hw: 30 });
  });
});
it("an older copy of a note from before the first sync is not a conflict", () => {
  const n = (body: string, versions: string[]): Note => ({ id: "n", courseId: "c", title: "ת", body, tags: [], versions: versions.map((b, i) => ({ at: i, body: b })) as Note["versions"], createdAt: 1, updatedAt: 1 });
  const join = (a: Note, b: Note) => joinNotes({ hlc: h(9), v: a }, { hlc: h(5, "b"), v: b }, { id: "a", name: "א" }, () => "ב", (t) => t, 1).kind;
  expect(join(n("ישן", []), n("חדש", ["ישן"]))).toBe("theirs"); expect(join(n("חדש", ["ישן"]), n("ישן", []))).toBe("mine"); expect(join(n("א", []), n("ב", []))).toBe("clash");
});
it("live: the later of each", () => { expect(mergeLive({ a: { hlc: h(1), v: 1 }, b: { hlc: h(5), v: 1 } }, { a: { hlc: h(2), v: 2 }, b: { hlc: h(4), v: 2 }, c: { hlc: h(1), v: 2 } })).toEqual({ a: { hlc: h(2), v: 2 }, b: { hlc: h(5), v: 1 }, c: { hlc: h(1), v: 2 } }); });

describe("the seal", () => {
  const raw = new Uint8Array(32).fill(3);
  it("opens with the same key only, for the same shard, and tells damage from a wrong key", async () => {
    const k = await makeKeys(raw, 1), other = await makeKeys(new Uint8Array(32).fill(4), 1), key = (x = k) => (e: number) => (e === x.epoch ? x.shard : undefined);
    const { bytes } = await sealShard(k, { shard: "tasks", rev: 3, by: "a", at: 1 }, { secret: "תרגיל 1" });
    expect(new TextDecoder().decode(bytes)).not.toContain("secret");
    expect((await openShard(key(), bytes, "tasks")).body).toEqual({ secret: "תרגיל 1" });
    await expect(openShard(key(other), bytes, "tasks")).rejects.toBeInstanceOf(WrongKey); await expect(openShard(() => undefined, bytes, "tasks")).rejects.toBeInstanceOf(WrongKey);
    await expect(openShard(key(), bytes, "grades")).rejects.toBeInstanceOf(ShardCorrupt);
    const cut = bytes.slice(0, -5); await expect(openShard(key(), cut, "tasks")).rejects.toBeInstanceOf(ShardCorrupt); await expect(openShard(key(), new Uint8Array(3), "tasks")).rejects.toBeInstanceOf(ShardCorrupt);
    const moved = bytes.slice(), at = new TextDecoder("ascii").decode(bytes.slice(0, 200)).indexOf('"rev":3'); moved[at + 6]++; // the open line is protected too
    await expect(openShard(key(), moved, "tasks")).rejects.toBeInstanceOf(WrongKey);
    expect(() => readHead(new TextEncoder().encode('HVR2\n{"v":3}\n'))).toThrow(ShardNewer);
  });
  it("another epoch and another purpose have other keys", async () => {
    const a = await makeKeys(raw, 1), b = await makeKeys(raw, 2); expect(a.pingSk).not.toEqual(b.pingSk); expect(a.pingSk).toEqual((await makeKeys(raw, 1)).pingSk);
    const p = await sealPing(a, { type: "shard" }), q = await sealPing(a, { type: "revoke", targetDeviceId: "x".repeat(20) });
    expect(p.length).toBe(q.length); expect(await openPing(a, p)).toEqual({ type: "shard" }); expect(await openPing(b, p)).toBeNull(); expect(await openPing(a, "%%")).toBeNull();
  });
  it("a file is checked against its own name", async () => {
    const k = await makeKeys(raw, 1), data = new TextEncoder().encode("pdf"), sha = await sha256(data), sealed = await sealBlob(k, sha, data);
    expect(await openBlob(() => k.shard, sha, sealed)).toEqual(data); await expect(openBlob(() => k.shard, "0".repeat(64), sealed)).rejects.toBeInstanceOf(ShardCorrupt);
  });
});
describe("the manifest", () => {
  const d = (o: Partial<DeviceRow> = {}): DeviceRow => ({ name: "x", type: "phone", officeMode: false, lastSeenAt: 1, lastSyncAt: 1, ...o });
  it("a removal stays, the later name wins, and each shard is at its later version", () => {
    const a = { ...emptyManifest(2), devices: { aaaa: d({ revokedAt: 5, revokedBy: "bbbb" }) }, shards: { tasks: { rev: 4, hash: "4", updatedAt: 1, updatedBy: "a" } } };
    const b = { ...emptyManifest(1), devices: { aaaa: d({ name: "חדש", editedAt: 9, lastSyncAt: 8 }) }, shards: { tasks: { rev: 3, hash: "3", updatedAt: 9, updatedBy: "b" } } };
    for (const m of [mergeManifest(a, b), mergeManifest(b, a)]) { expect(m.devices.aaaa).toMatchObject({ revokedAt: 5, name: "חדש", lastSyncAt: 8 }); expect(m.shards.tasks.rev).toBe(4); expect(m.keyEpoch).toBe(2); }
  });
  it("reads only what it knows", () => {
    expect(readManifest("{")).toBeNull(); expect(() => readManifest('{"version":3,"devices":{},"shards":{}}')).toThrow("BACKUP_NEWER");
    expect(Object.keys(readManifest(JSON.stringify({ version: 2, keyEpoch: 1, devices: { "../x": {}, aaaa: { name: 5 } }, shards: { "../../x": { rev: 1 }, "notes/a": { rev: 1 } } }))!.shards)).toEqual(["notes/a"]);
  });
  it("a removed or disconnected device doesn't hold marks of deletion", () => {
    const m = { ...emptyManifest(), devices: { aaaa: d({ lastSyncAt: 9e6 }), bbbb: d({ revokedAt: 1 }), cccc: d({ leftAt: 1 }) } };
    expect(everyoneKnows(m, 1e6, 9e6)).toBe(true); expect(everyoneKnows({ ...m, devices: { ...m.devices, dddd: d() } }, 1e6, 9e6)).toBe(false); expect(everyoneKnows({ ...m, devices: { dddd: d() } }, 1e6, 1e6 + 31 * 86_400_000)).toBe(true);
  });
});
