import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { HavrutaDB } from "../src/db/db";

/** The schema before the sync tables, taken from the class itself without its last version. */
it("a device on schema 15 keeps every row of every table, and gets the sync tables empty", async () => {
  const name = "havruta-upgrade-v15", now = new HavrutaDB("shape"); await now.open();
  const added = ["syncMeta", "syncOutbox", "syncRows"], shape = Object.fromEntries(now.tables.filter((t) => !added.includes(t.name)).map((t) => [t.name, [t.schema.primKey.src, ...t.schema.indexes.map((i) => i.src)].join(", ")]));
  now.close(); expect(Object.keys(shape)).toHaveLength(now.tables.length - 3);
  const old = new Dexie(name); old.version(15).stores(shape); await old.open();
  for (const t of old.tables) await t.bulkPut([1, 2, 3].map((n) => ({ ...(t.schema.primKey.auto ? {} : { [t.schema.primKey.keyPath as string]: `${t.name}-${n}` }), text: `שורה ${n}`, updatedAt: n })));
  const before = Object.fromEntries(await Promise.all(old.tables.map(async (t) => [t.name, await t.toArray()]))); old.close();

  const db = new HavrutaDB(name); await db.open();
  expect(db.verno).toBe(16);
  for (const t of Object.keys(shape)) expect(await db.table(t).toArray(), t).toEqual(before[t]);
  for (const t of added) expect(await db.table(t).count()).toBe(0);
  await db.syncRows.put({ d: "tasks", id: "a", hlc: "x", hash: "", dirty: 1 }); expect(await db.syncRows.where("dirty").equals(1).count()).toBe(1);
  await db.syncOutbox.add({ domain: "tasks", dirtyAt: 1, retryCount: 0 }); await db.syncMeta.put({ key: "deviceId", value: "x" });
  db.close(); await Dexie.delete(name);
});
