import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DB_VERSION, db, setKV, getKV } from "../src/db/db";
import { exportSnapshot } from "../src/db/snapshot";
import { vault } from "../src/crypto/vault";
import { syncNow, BACKUP, VAULT } from "../src/cloud";
import { CloudConflict, safeFileName, type CloudFile, type CloudProvider } from "../src/cloud/types";
import { apiArg, dropbox } from "../src/cloud/dropbox";

/** In-memory provider with versioned files, to test the sync engine. */
function memoryCloud(opts: { conflictsBeforeSuccess?: number } = {}) {
  const files = new Map<string, { data: unknown; v: number }>();
  let conflicts = opts.conflictsBeforeSuccess ?? 0;
  const p: CloudProvider & { files: typeof files } = {
    files, id: "folder", name: "Mem",
    available: async () => true, connected: async () => "mem", connect: async () => "mem", disconnect: async () => {}, silentReady: async () => true,
    async read<T>(name: string): Promise<CloudFile<T> | null> {
      const f = files.get(name);
      return f ? { data: structuredClone(f.data) as T, etag: String(f.v) } : null;
    },
    async write(name, data, etag) {
      const cur = files.get(name);
      if (conflicts > 0 && name === BACKUP) { conflicts--; files.set(name, { data: cur?.data ?? data, v: (cur?.v ?? 0) + 1 }); throw new CloudConflict(); }
      if (etag && cur && String(cur.v) !== etag) throw new CloudConflict();
      files.set(name, { data: structuredClone(data), v: (cur?.v ?? 0) + 1 });
    },
    async saveText() {},
  };
  return p;
}

describe("cloud sync engine", () => {
  it("never puts device-local keys (vault, cloud tokens) into the backup", async () => {
    await setKV("cloud.folder.handle", { fake: true });
    await setKV("vault.secrets", { x: 1 });
    await setKV("settings.displayName", "Dana");
    const keys = (await exportSnapshot()).kv.map((r) => r.key);
    expect(keys).toContain("settings.displayName");
    expect(keys.some((k) => k.startsWith("vault.") || k.startsWith("cloud."))).toBe(false);
  });

  it("first sync uploads; the vault is uploaded only when allowed", async () => {
    await vault.wipe();
    await vault.create("pin-123456");
    const cloud = memoryCloud();
    await setKV("settings.syncVault", false);
    expect((await syncNow(cloud)).pulled).toBe(false);
    expect(cloud.files.has(BACKUP)).toBe(true);
    expect(cloud.files.has(VAULT)).toBe(false);
    await setKV("settings.syncVault", true);
    await syncNow(cloud);
    expect(cloud.files.has(VAULT)).toBe(true);
  }, 20000);

  it("merges what another device uploaded", async () => {
    const cloud = memoryCloud();
    await syncNow(cloud);
    const remote = cloud.files.get(BACKUP)!.data as any;
    remote.posts.push({ id: "from-laptop", courseHash: "h", kind: "summary", author: "a", body: "x", tags: [], createdAt: 5, upvotes: 0 });
    remote.sha256 = undefined; // edited by hand: an older backup without a hash
    cloud.files.set(BACKUP, { data: remote, v: 99 });
    expect((await syncNow(cloud)).pulled).toBe(true);
    expect(await db.posts.get("from-laptop")).toBeTruthy();
  });

  it("retries when the cloud copy changed mid-sync", async () => {
    const cloud = memoryCloud({ conflictsBeforeSuccess: 1 });
    await syncNow(cloud);
    expect(cloud.files.get(BACKUP)!.v).toBe(2);
    expect(await getKV("cloud.lastSync", 0)).toBeGreaterThan(0);
  });

  it("makes safe file names", () => {
    expect(safeFileName('סיכום: פרק 1/2 "חשוב"')).toBe("סיכום_ פרק 1_2 _חשוב_");
  });
});

describe("dropbox provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("escapes non-ASCII in the Dropbox-API-Arg header", () => {
    expect(apiArg({ path: "/summaries/סיכום.md" })).toBe('{"path":"/summaries/\\u05e1\\u05d9\\u05db\\u05d5\\u05dd.md"}');
  });

  it("reads, reports missing files, and turns 409 conflicts into CloudConflict", async () => {
    await setKV("settings.dropboxAppKey", "app-key");
    await vault.set("cloud:dropbox:refresh", "refresh-tok");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "acc", expires_in: 14400 }));
      const arg = JSON.parse(String((init.headers as Record<string, string>)["Dropbox-API-Arg"] ?? "{}"));
      if (url.endsWith("/files/download") && arg.path === "/missing.json") return new Response('{"error_summary":"path/not_found/"}', { status: 409 });
      if (url.endsWith("/files/download")) return new Response('{"a":1}', { headers: { "Dropbox-API-Result": '{"rev":"r1"}' } });
      if (url.endsWith("/files/upload") && arg.mode?.update === "stale") return new Response('{"error_summary":"path/conflict/file/"}', { status: 409 });
      if (url.endsWith("/files/upload")) return new Response("{}");
      return new Response("{}", { status: 404 });
    }));
    expect(await dropbox.read("missing.json")).toBeNull();
    expect(await dropbox.read("havruta-backup.json")).toEqual({ data: { a: 1 }, etag: "r1" });
    await expect(dropbox.write("havruta-backup.json", { b: 2 }, "stale")).rejects.toBeInstanceOf(CloudConflict);
    await dropbox.write("havruta-backup.json", { b: 2 }, "r1");
    const tokenCall = calls.find((c) => c.url.endsWith("/oauth2/token"))!;
    expect(String(tokenCall.init.body)).toContain("grant_type=refresh_token");
    expect(String(tokenCall.init.body)).not.toContain("secret");
    expect(calls.filter((c) => c.url.endsWith("/oauth2/token")).length).toBe(1); // access token cached
  });
  it("deletes an old backup file: gone, never there, or an error that is told", async () => {
    let answer = () => new Response("{}"); const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { if (url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "acc", expires_in: 14400 })); asked.push(`${url.split("/2/")[1]} ${String(init.body)}`); return answer(); }));
    expect(await dropbox.remove!("havruta-vault.json")).toBe(true); expect(asked).toEqual(['files/delete_v2 {"path":"/havruta-vault.json"}']);
    answer = () => new Response('{"error_summary":"path_lookup/not_found/"}', { status: 409 }); expect(await dropbox.remove!("havruta-vault.json")).toBe(false);
    answer = () => new Response('{"error_summary":"too_many_write_operations/"}', { status: 409 }); await expect(dropbox.remove!("havruta-vault.json")).rejects.toThrow("409");
  });
  it("lists, sends and brings PDFs as real files, page after page", async () => {
    const f = (n: string) => ({ ".tag": "file", path_display: `/summaries/חדו״א/${n}`, path_lower: `/summaries/חדו״א/${n.toLowerCase()}`, rev: `r-${n}`, size: 7, server_modified: "2026-12-20T10:00:00Z" }), args: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const head = (init.headers as Record<string, string>)["Dropbox-API-Arg"]; if (head) args.push(JSON.parse(head));
      if (url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "acc", expires_in: 14400 }));
      if (url.endsWith("/list_folder")) return new Response(JSON.stringify({ entries: [{ ".tag": "folder", path_lower: "/summaries/חדו״א", path_display: "/summaries/חדו״א" }, f("A.pdf"), f("x.md")], cursor: "c", has_more: true }));
      if (url.endsWith("/list_folder/continue")) return new Response(JSON.stringify({ entries: [f("b.PDF")], cursor: "c", has_more: false }));
      if (url.endsWith("/files/upload")) return new Response(JSON.stringify(f("A.pdf")));
      return new Response("%PDF", { status: 200 });
    }));
    const list = await dropbox.listPdfs!(); expect(list.map((x) => [x.path, x.rev])).toEqual([["חדו״א/A.pdf", "r-A.pdf"], ["חדו״א/b.PDF", "r-b.PDF"]]);
    expect(await dropbox.putPdf!("חדו״א/A.pdf", new Blob(["%PDF"]), list[0].ref)).toMatchObject({ path: "חדו״א/A.pdf", ref: "/summaries/חדו״א/a.pdf" }); expect(args[0]).toMatchObject({ path: "/summaries/חדו״א/a.pdf", mode: "overwrite" });
    expect(await (await dropbox.getPdf!(list[0].ref))!.text()).toBe("%PDF");
  });
});

import { isMsalReturn } from "../src/cloud/msalReturn";
describe("isMsalReturn", () => {
  const b64u = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  it("spots an MSAL popup response in the hash or query", () => {
    const state = `${b64u({ id: "abc", meta: { interactionType: "popup" } })}|x`;
    expect(isMsalReturn({ hash: `#code=1&state=${encodeURIComponent(state)}`, search: "" })).toBe(true);
    expect(isMsalReturn({ hash: "", search: `?code=1&state=${encodeURIComponent(state)}` })).toBe(true);
  });
  it("leaves Dropbox responses and normal routes alone", () => {
    expect(isMsalReturn({ hash: "", search: "?code=1&state=6f1c2d3e-aaaa-bbbb-cccc-1234567890ab" })).toBe(false);
    expect(isMsalReturn({ hash: "#/settings", search: "" })).toBe(false);
  });
});

import { cleanAttachments } from "../src/social/nostr";
describe("cleanAttachments", () => {
  it("keeps https links only, at most 5, with trimmed names", () => {
    const raw = [
      { name: "a.pdf", url: "https://drive.google.com/file/d/1/view", size: 10 },
      { name: "bad", url: "javascript:alert(1)" },
      { name: "http", url: "http://example.com/x" },
      { name: "x".repeat(300), url: "https://www.dropbox.com/s/abc" },
      "junk", null, { url: "https://a.b" },
    ];
    const out = cleanAttachments(raw)!;
    expect(out.map((a) => a.url)).toEqual(["https://drive.google.com/file/d/1/view", "https://www.dropbox.com/s/abc"]);
    expect(out[1].name.length).toBe(120);
    expect(cleanAttachments("nope")).toBeUndefined();
  });
});

describe("grades in backups", () => {
  it("never writes grades or credits in plain text, and restores them with the same vault", async () => {
    const { db, setKV } = await import("../src/db/db");
    const { exportSnapshot, importSnapshot } = await import("../src/db/snapshot");
    const { vault } = await import("../src/crypto/vault");
    if (!(await vault.exists())) await vault.create("123456"); else await vault.unlock("123456").catch(() => {});
    await db.grades.put({ id: "c1:7", courseId: "c1", itemId: 7, name: "Secret exam", itemtype: "mod", raw: 93.5, min: 0, max: 100 });
    await setKV("grades.meta", { c1: { credits: 4.5, manual: 97 } });
    const snap = await exportSnapshot();
    const text = JSON.stringify(snap);
    expect(text).not.toContain("Secret exam");
    expect(text).not.toContain("93.5");
    expect(text).not.toContain("grades.meta");
    expect(snap.sealedGrades).toBeTruthy();
    await db.grades.clear();
    await db.kv.delete("grades.meta");
    await importSnapshot(snap);
    expect((await db.grades.get("c1:7"))?.raw).toBe(93.5);
    expect((await db.kv.get("grades.meta"))?.value).toEqual({ c1: { credits: 4.5, manual: 97 } });
  });
});

describe("backup merge safety", () => {
  it("refuses tampered and newer-schema backups without touching local data", async () => {
    const { db, setKV, getKV } = await import("../src/db/db");
    const { exportSnapshot, importSnapshot } = await import("../src/db/snapshot");
    await setKV("settings.displayName", "local");
    const snap = await exportSnapshot();
    expect(snap.schema).toBe(DB_VERSION);
    expect(snap.sha256).toMatch(/^[0-9a-f]{64}$/);
    const tampered = { ...snap, kv: snap.kv.map((r) => (r.key === "settings.displayName" ? { ...r, value: "evil", updatedAt: Date.now() + 1000 } : r)) };
    await expect(importSnapshot(tampered)).rejects.toThrow("BACKUP_CORRUPT");
    await expect(importSnapshot({ ...snap, schema: 99, sha256: undefined })).rejects.toThrow("BACKUP_NEWER");
    await expect(importSnapshot({ nope: 1 } as never)).rejects.toThrow("BACKUP_CORRUPT");
    // a JSON round trip (what every cloud does) keeps the hash valid
    await importSnapshot(JSON.parse(JSON.stringify(snap)));
    expect(await getKV("settings.displayName", "")).toBe("local");
    void db;
  });

  it("a disconnected account or left group does not come back from an older backup, but reconnecting wins", async () => {
    const { db, addTombstone } = await import("../src/db/db");
    const { exportSnapshot, importSnapshot } = await import("../src/db/snapshot");
    const acc = { id: "il-x:1", institutionId: "il-x", userId: 1, fullname: "A", siteUrl: "https://m.x", tokenRef: "moodle:il-x:1", createdAt: 1000 };
    await db.accounts.put(acc);
    await db.groups.put({ id: "grp1", name: "G", courseHash: "h", key: "k", createdAt: 1000 });
    const old = await exportSnapshot();
    await db.accounts.delete(acc.id); await addTombstone("accounts", acc.id, 2000);
    await db.groups.delete("grp1"); await addTombstone("groups", "grp1", 2000);
    await importSnapshot(old);
    expect(await db.accounts.get(acc.id)).toBeUndefined();
    expect(await db.groups.get("grp1")).toBeUndefined();
    // reconnect later on another device: its backup has a newer createdAt
    const later = await exportSnapshot();
    later.accounts.push({ ...acc, createdAt: 3000 }); later.sha256 = undefined;
    await importSnapshot(later);
    expect(await db.accounts.get(acc.id)).toBeTruthy();
  });

  it("ignores rows stamped far in the future (clock skew)", async () => {
    const { setKV, getKV } = await import("../src/db/db");
    const { exportSnapshot, importSnapshot } = await import("../src/db/snapshot");
    await setKV("settings.relays", ["wss://a"]);
    const snap = await exportSnapshot();
    snap.kv = snap.kv.map((r) => (r.key === "settings.relays" ? { ...r, value: ["wss://evil"], updatedAt: Date.now() + 3 * 86400_000 } : r));
    snap.sha256 = undefined;
    await importSnapshot(snap);
    expect(await getKV("settings.relays", [])).toEqual(["wss://a"]);
  });
});

describe("local backup file", () => {
  it("restores with the right password only, never carries the admin key, and leaves data alone on failure", async () => {
    const { makeBackupFile, restoreBackupFile } = await import("../src/backup/localFile");
    const { vault } = await import("../src/crypto/vault");
    const { setKV, getKV } = await import("../src/db/db");
    if (!(await vault.exists())) await vault.create("123456"); else await vault.unlock("123456").catch(() => {});
    await vault.set("llm:anthropic", "sk-ant-backup");
    await vault.set("admin-nostr-sk", "ff".repeat(32));
    await setKV("settings.displayName", "before");
    const file = await makeBackupFile("long-password-1", true, 1000);
    expect(JSON.stringify(file)).not.toContain("sk-ant-backup");
    await expect(makeBackupFile("short", true)).rejects.toThrow("WEAK_PASSWORD");
    await vault.remove("llm:anthropic");
    await setKV("settings.displayName", "after");
    await expect(restoreBackupFile(file, "wrong-password")).rejects.toThrow("BAD_PASSWORD");
    await expect(restoreBackupFile({ kind: "x" }, "long-password-1")).rejects.toThrow("NOT_A_BACKUP");
    expect(await vault.get("llm:anthropic")).toBeNull();
    const r = await restoreBackupFile(file, "long-password-1");
    expect(r.secrets).toBeGreaterThan(0);
    expect(await vault.get("llm:anthropic")).toBe("sk-ant-backup");
    expect(await getKV("settings.displayName", "")).toBe("after"); // newer local value wins the merge
    await vault.remove("admin-nostr-sk");
    await restoreBackupFile(file, "long-password-1");
    expect(await vault.get("admin-nostr-sk")).toBeNull();
  }, 30000);
});
