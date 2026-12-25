import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { readWs, sealOldWorkspaces, updateWs } from "../src/staff/workspace";
import { emptyGrade, rescale } from "../src/staff/grading";

const put = (n: number) => updateWs("c", (w) => { w.grades.a = { ...(w.grades.a ?? {}), [n]: { ...emptyGrade(), comment: `about ${n}` } }; });
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await vault.create("123456"); });

describe("the staff workspace on this device", () => {
  it("is written encrypted, and quick edits don't lose each other", async () => {
    await Promise.all([put(1), put(2), put(3)]);
    expect(JSON.stringify(await db.kv.get("staff.ws.c"))).not.toContain("about");
    expect(Object.keys((await readWs("c")).grades.a)).toEqual(["1", "2", "3"]);
  });
  it("an old readable one is encrypted, and nothing in it changes", async () => {
    await setKV("staff.ws.c", { grades: { a: { 7: { ...emptyGrade(), comment: "old words" } } }, me: "dana" });
    await sealOldWorkspaces();
    expect(JSON.stringify(await db.kv.toArray())).not.toContain("old words");
    expect(await readWs("c")).toMatchObject({ me: "dana", grades: { a: { 7: { comment: "old words" } } } });
  });
  it("while locked nothing is written over it", async () => {
    await put(1); vault.lock();
    await expect(put(2)).rejects.toThrow("LOCKED");
    expect((await readWs("c")).grades).toEqual({});
    await vault.unlock("123456");
    expect(Object.keys((await readWs("c")).grades.a)).toEqual(["1"]);
  });
  it("a grade out of another maximum keeps its share", () => { expect([rescale(85, 100, 50), rescale(100, 100, 20), rescale(1, 3, 10)]).toEqual([42.5, 20, 3.33]); });
});
