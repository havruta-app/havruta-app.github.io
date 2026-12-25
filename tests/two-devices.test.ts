/** Two devices, two codes, one cloud: neither may ever destroy the other's keys or grades. */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, getKV, setKV } from "../src/db/db";
import { vault } from "../src/crypto/vault";
import { owns } from "../src/crypto/vaultJoin";
import { adoptVault, BACKUP, finishRestore, FOREIGN, forgetRestore, pausedCloud, restoreVault, syncNow, VAULT } from "../src/cloud";
import type { CloudProvider } from "../src/cloud/types";

function cloud() {
  const files = new Map<string, { data: any; v: number }>();
  const p = {
    files, id: "folder", name: "Mem", available: async () => true, connected: async () => "me", connect: async () => "me", disconnect: async () => {}, silentReady: async () => true,
    read: async (n: string) => { const f = files.get(n); return f ? { data: structuredClone(f.data), etag: String(f.v) } : null; },
    write: async (n: string, data: unknown) => { files.set(n, { data: structuredClone(data), v: (files.get(n)?.v ?? 0) + 1 }); },
    saveText: async () => {},
  };
  return p as unknown as CloudProvider & { files: typeof files };
}
const newDevice = async () => { vault.lock(); await Promise.all(db.tables.map((t) => t.clear())); };
const grade = (id: string) => ({ id, courseId: "a1:1", accountId: "a1", itemName: id, updatedAt: 1 }) as any;
const account = (id: string) => ({ id, institutionId: "il-technion", userId: 1, fullname: "N", siteUrl: "https://m.example", tokenRef: `moodle:${id}`, createdAt: 1 }) as any;

/** The computer: one institution, an AI key, a grade, all backed up. */
async function computer(c: CloudProvider) {
  await newDevice();
  await vault.create("computer-1");
  await db.accounts.put(account("a1"));
  await vault.set("moodle:a1", "token-1"); await vault.set("llm:anthropic", "ai-1"); await vault.set("nostr:sk", "computer-id");
  await db.grades.put(grade("g1"));
  await syncNow(c);
}

describe("two devices on one cloud", () => {
  beforeEach(newDevice);

  it("a second device with its own code leaves the first one's keys and grades alone, and still merges the rest", async () => {
    const c = cloud(); await computer(c);
    const keys = structuredClone(c.files.get(VAULT)!.data), sealed = structuredClone(c.files.get(BACKUP)!.data.sealedGrades);
    await newDevice(); await vault.create("phone-code"); await db.grades.put(grade("mine"));
    await setKV("settings.displayName", "Noa");
    for (let i = 0; i < 2; i++) expect((await syncNow(c)).foreign).toBe(true); // also the second time round
    expect(c.files.get(VAULT)!.data).toEqual(keys);
    expect(c.files.get(BACKUP)!.data.sealedGrades).toEqual(sealed);
    expect(c.files.get(BACKUP)!.data.kv.some((r: any) => r.value === "Noa")).toBe(true);
    expect(await db.accounts.get("a1")).toBeTruthy();
    expect(await getKV(FOREIGN, null)).toBe("folder");
  }, 30_000);

  it("the other device's code joins the two, and nothing on this one is lost", async () => {
    const c = cloud(); await computer(c);
    await newDevice(); await vault.create("phone-code");
    await vault.set("moodle:b2", "token-2"); await vault.set("nostr:sk", "phone-id");
    await db.accounts.put(account("b2"));
    await setKV("miluim.dossier", await vault.sealJSON({ days: 3 }));
    await syncNow(c);
    await expect(adoptVault(c, "wrong-code")).rejects.toThrow("BAD_PIN");
    expect(await vault.get("moodle:b2")).toBe("token-2");
    expect(await adoptVault(c, "computer-1")).toBe(true);
    expect(await vault.get("moodle:a1")).toBe("token-1"); expect(await vault.get("moodle:b2")).toBe("token-2"); expect(await vault.get("llm:anthropic")).toBe("ai-1");
    expect(await vault.get("nostr:sk")).toBe("computer-id"); expect(await vault.get("before:nostr:sk")).toBe("phone-id");
    expect(await vault.openJSON(await getKV<any>("miluim.dossier", null))).toEqual({ days: 3 });
    expect(await db.grades.get("g1")).toBeTruthy();
    expect(await getKV(FOREIGN, null)).toBeNull();
    vault.lock(); await expect(vault.unlock("phone-code")).rejects.toThrow("BAD_PIN"); await vault.unlock("computer-1");
    // And the computer, next time, finds the phone's institution working too.
    const both = structuredClone([...c.files]);
    await newDevice(); await vault.importBlob(both.find(([n]) => n === VAULT)![1].data); await vault.unlock("computer-1"); await vault.remove("moodle:b2");
    expect((await syncNow(c)).foreign).toBe(false);
    expect(await vault.get("moodle:b2")).toBe("token-2");
  }, 40_000);

  it("giving up the other keys happens only when asked", async () => {
    const c = cloud(); await computer(c);
    await newDevice(); await vault.create("phone-code"); await vault.set("llm:openai", "x");
    await syncNow(c, { replace: true });
    expect(await owns(c.files.get(VAULT)!.data)).toBe(true);
    expect((await syncNow(c)).foreign).toBe(false);
  }, 30_000);

  it("changing the code with the recovery key keeps it the same vault", async () => {
    const c = cloud(); await newDevice(); await vault.create("first-code"); const key = await vault.createRecoveryKey(); await vault.set("turn", "t"); await syncNow(c);
    vault.lock(); await vault.recover(key, "second-code");
    expect((await syncNow(c)).foreign).toBe(false);
  }, 30_000);

  it("a restored phone gets its courses after the code, also after a reload or a paused sign-in", async () => {
    const c = cloud(); await computer(c);
    const real = await import("../src/cloud"), folder = real.PROVIDERS.find((p) => p.id === "folder")!;
    const saved = { ...folder }; let silent = false;
    Object.assign(folder, c, { silentReady: async () => silent });
    try {
      await newDevice();
      expect(await restoreVault(folder)).toBe(true);
      await vault.unlock("computer-1"); await finishRestore();
      expect(await db.accounts.count()).toBe(0); // Google wants a click first
      expect(await pausedCloud()).toMatchObject({ pending: true });
      silent = true; await finishRestore();
      expect(await db.accounts.count()).toBe(1); expect(await db.grades.count()).toBe(1);
      expect(await pausedCloud()).toBeNull();
      // Starting over after a forgotten code: nothing pending is left to run against the new vault.
      await newDevice(); await restoreVault(folder); await vault.wipe(); await forgetRestore();
      const before = structuredClone(c.files.get(VAULT)!.data);
      await vault.create("brand-new-1"); await finishRestore();
      expect(c.files.get(VAULT)!.data).toEqual(before);
      await expect(restoreVault(folder)).rejects.toThrow("VAULT_EXISTS");
    } finally { Object.assign(folder, saved); }
  }, 40_000);
});
