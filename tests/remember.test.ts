import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });

/** A fresh page over the same database: nothing left in memory. */
async function reload() {
  vi.resetModules();
  const [{ vault }, { db }] = await Promise.all([import("../src/crypto/vault"), import("../src/db/db")]);
  return { vault, db };
}

describe("remember on this device", () => {
  beforeEach(async () => { const { vault, db } = await reload(); await vault.wipe(); await Promise.all(db.tables.map((t) => t.clear())); store.clear(); });

  it("is off unless chosen: a reload asks for the code", async () => {
    let { vault } = await reload();
    await vault.create("sod-1234"); await vault.set("moodle:1", "tok");
    ({ vault } = await reload());
    expect(await vault.resume()).toBe(false);
    expect(vault.isUnlocked()).toBe(false);
  });
  it("opens after a reload with everything inside, and the key can't be taken out", async () => {
    let { vault, db } = await reload();
    await vault.create("sod-1234"); await vault.set("moodle:1", "tok");
    expect(await vault.remember(true)).toBe(true);
    ({ vault, db } = await reload());
    expect(await vault.resume()).toBe(true);
    expect(await vault.get("moodle:1")).toBe("tok");
    const row = (await db.kv.get("vault.device"))!.value as { key: CryptoKey };
    expect(row.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", row.key)).rejects.toThrow();
    const { exportSnapshot } = await import("../src/db/snapshot");
    expect(JSON.stringify([await exportSnapshot(), await vault.exportBlob()])).not.toContain("vault.device");
  });
  it("logging out brings the code back, even if the page closes at once", async () => {
    let { vault, db } = await reload();
    await vault.create("sod-1234"); await vault.remember(true);
    const row = (await db.kv.get("vault.device"))!;
    vault.lock();
    await new Promise((r) => setTimeout(r, 30));
    await db.kv.put(row); // as if the delete never reached the disk
    ({ vault, db } = await reload());
    expect(await vault.resume()).toBe(false);
    expect(vault.wantsRemember()).toBe(true); // the box comes ticked
    await vault.unlock("sod-1234");
    expect(vault.isUnlocked()).toBe(true);
  });
  it("another vault or a wipe is never opened by an old key", async () => {
    let { vault, db } = await reload();
    await vault.create("sod-1234"); await vault.remember(true);
    const meta = (await db.kv.get("vault.meta"))!;
    await db.kv.put({ ...meta, value: { ...(meta.value as object), salt: "AAAA", id: undefined } });
    ({ vault, db } = await reload());
    expect(await vault.resume()).toBe(false);
    await vault.wipe();
    expect(vault.remembered()).toBe(false);
  });
  it("joining another device's vault keeps the choice, with the new key", async () => {
    let { vault } = await reload();
    await vault.create("other-code"); await vault.set("llm:openai", "k");
    const blob = (await vault.exportBlob())!;
    await vault.wipe(); await vault.create("sod-1234"); await vault.set("moodle:1", "tok"); await vault.remember(true);
    const { adopt } = await import("../src/crypto/vaultJoin");
    await adopt(blob, "other-code");
    ({ vault } = await reload());
    expect(await vault.resume()).toBe(true);
    expect([await vault.get("moodle:1"), await vault.get("llm:openai")]).toEqual(["tok", "k"]);
  });
  it("replacing the code keeps the choice, with the new key", async () => {
    let { vault } = await reload();
    await vault.create("sod-1234"); await vault.set("moodle:1", "tok"); await vault.remember(true);
    await (await import("../src/sync/join")).replaceCode("new-code-9");
    ({ vault } = await reload());
    expect(await vault.resume()).toBe(true);
    expect(await vault.get("moodle:1")).toBe("tok");
  });
  it("a key from before the code was replaced opens nothing", async () => {
    let { vault, db } = await reload();
    await vault.create("sod-1234"); await vault.set("moodle:1", "tok"); await vault.remember(true);
    const old = (await db.kv.get("vault.device"))!;
    await (await import("../src/sync/join")).replaceCode("new-code-9");
    await db.kv.put(old); // as if the page closed before the new one was written
    ({ vault, db } = await reload());
    expect(await vault.resume()).toBe(false);
    await vault.unlock("new-code-9");
    expect(await vault.get("moodle:1")).toBe("tok");
  });
  it("an office or public computer always asks for the code", async () => {
    let { vault } = await reload();
    await vault.create("sod-1234"); await vault.remember(true);
    await (await import("../src/sync/device")).describe({ officeMode: true });
    expect(vault.remembered()).toBe(false);
    expect(await vault.remember(true)).toBe(false);
    ({ vault } = await reload());
    expect(await vault.resume()).toBe(false);
  });
});
