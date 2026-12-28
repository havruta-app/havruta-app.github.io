import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudConflict } from "../src/cloud/types";
import { adoptToken } from "../src/cloud/gdrive";
import { secrets } from "../src/cloud/secrets";
import { driveStore, dropboxStore, onedriveStore, polite } from "../src/sync/cloudStore";
import type { ShardStore } from "../src/sync/engine";
import { db } from "../src/db/db";

const enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array) => new TextDecoder().decode(b);
const json = (x: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(x), { status, headers });
const body = async (init?: RequestInit) => new Uint8Array(await new Response(init?.body as BodyInit).arrayBuffer());
vi.mock("../src/cloud/onedrive", async (orig) => ({ ...(await orig<object>()), graph: (path: string, init: RequestInit = {}) => fetch(`https://graph.microsoft.com/v1.0${path}`, init) }));

/** Google Drive, as much of it as the store uses: names may repeat, and a write is never refused. */
function fakeDrive() {
  interface F { id: string; name: string; parent?: string; folder: boolean; at: string; revs: { id: string; data: Uint8Array }[]; trashed?: boolean }
  const files = new Map<string, F>(); let n = 0, clock = 0; const hooks: { before?: (kind: string, name: string) => Promise<void> | void; fail?: (url: string) => Response | null } = {}, calls: string[] = [];
  const add = (name: string, parent: string | undefined, folder: boolean, data?: Uint8Array) => { const f: F = { id: `id${++n}`, name, parent, folder, at: String(++clock).padStart(6, "0"), revs: data ? [{ id: `r${++n}`, data }] : [] }; files.set(f.id, f); return f; };
  const handler = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input)), m = init.method ?? "GET"; calls.push(`${m} ${url.pathname}`);
    const bad = hooks.fail?.(String(input)); if (bad) return bad;
    if (url.pathname.endsWith("/about")) return json({ user: { emailAddress: "someone" } });
    const id = /\/files\/([^/]+)/.exec(url.pathname)?.[1], f = id ? files.get(id) : undefined;
    if (url.pathname.startsWith("/upload")) {
      const raw = await body(init);
      if (f) { await hooks.before?.("patch", f.name); f.revs.push({ id: `r${++n}`, data: raw }); return json({ id: f.id }); }
      const text = new TextDecoder("latin1").decode(raw), meta = JSON.parse(dec(raw).split("\r\n\r\n")[1].split("\r\n--")[0]) as { name: string; parents: string[] };
      if (!files.has(meta.parents[0])) return json({}, 404);
      await hooks.before?.("create", meta.name);
      const from = text.indexOf("\r\n\r\n", text.indexOf("\r\n\r\n") + 4) + 4, to = text.lastIndexOf("\r\n--"); return json({ id: add(meta.name, meta.parents[0], false, raw.slice(from, to)).id });
    }
    if (url.pathname.endsWith("/revisions")) return json({ revisions: f!.revs.map((r) => ({ id: r.id })) });
    if (id) {
      if (!f) return json({}, 404); if (m === "DELETE") { files.delete(id); return new Response(null, { status: 204 }); }
      if (url.searchParams.get("alt") === "media") return new Response(f.revs.at(-1)!.data as BodyInit); return json({ trashed: !!f.trashed });
    }
    if (m === "POST") { const j = JSON.parse(String(init.body)) as { name: string; parents?: string[] }; await hooks.before?.("folder", j.name); return json({ id: add(j.name, j.parents?.[0], true).id }); }
    const q = url.searchParams.get("q")!, name = /name='([^']+)'/.exec(q)?.[1], parent = /'([^']+)' in parents/.exec(q)?.[1], folder = /mimeType=/.test(q) ? true : /mimeType!=/.test(q) ? false : undefined;
    if (parent && !files.has(parent)) return json({ error: { status: "notFound" } }, 404);
    return json({ files: [...files.values()].filter((x) => !x.trashed && (!name || x.name === name) && (!parent || x.parent === parent) && (folder === undefined || x.folder === folder)).map((x) => ({ id: x.id, name: x.name, headRevisionId: x.revs.at(-1)?.id, createdTime: x.at })) });
  };
  return { files, add, hooks, handler, calls, named: (n: string) => [...files.values()].filter((f) => f.name === n) };
}
function fakeDropbox() {
  const files = new Map<string, { rev: string; data: Uint8Array }>(); let n = 0;
  return { files, handler: async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input); if (url.endsWith("/token")) return json({ access_token: "t", expires_in: 9999 });
    const arg = JSON.parse((init.headers as Record<string, string>)["Dropbox-API-Arg"] ?? String(init.body)) as { path: string; mode?: string | { update: string } }, f = files.get(arg.path);
    if (url.endsWith("/download")) return f ? new Response(f.data as BodyInit, { headers: { "Dropbox-API-Result": JSON.stringify({ rev: f.rev }) } }) : json({ error_summary: "path/not_found/.." }, 409);
    if (url.endsWith("/delete_v2")) { files.delete(arg.path); return json({}); }
    if (arg.mode === "add" ? f : (arg.mode as { update: string }).update !== f?.rev) return json({ error_summary: "path/conflict/file/.." }, 409);
    const rev = `rev${++n}`; files.set(arg.path, { rev, data: await body(init) }); return json({ rev });
  } };
}
function fakeOneDrive() {
  const files = new Map<string, { tag: string; data: Uint8Array }>(); let n = 0;
  return { files, handler: async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = decodeURIComponent(String(input)); if (url.startsWith("https://dl/")) return new Response(files.get(url.slice(11))!.data as BodyInit);
    const path = /approot:\/(.+?)(:\/content.*)?$/.exec(url)![1], f = files.get(path), match = (init.headers as Record<string, string> | undefined)?.["if-match"];
    if (init.method === "DELETE") { files.delete(path); return new Response(null, { status: 204 }); }
    if (init.method !== "PUT") return f ? json({ eTag: f.tag, "@microsoft.graph.downloadUrl": `https://dl/${encodeURIComponent(path)}` }) : json({}, 404);
    if (match ? f?.tag !== match : /conflictBehavior=fail/.test(url) && f) return json({}, match ? 412 : 409);
    const tag = `e${++n}`; files.set(path, { tag, data: await body(init) }); return json({ eTag: tag });
  } };
}

let drive: ReturnType<typeof fakeDrive>;
beforeEach(async () => { drive = fakeDrive(); await db.kv.clear(); });
afterEach(() => vi.unstubAllGlobals());

const clouds: [string, () => Promise<{ store: ShardStore; keys: () => string[] }>][] = [
  ["Google Drive", async () => { vi.stubGlobal("fetch", drive.handler); await adoptToken({ token: "t", exp: Date.now() + 9e6 }); return { store: driveStore(), keys: () => [...drive.files.values()].filter((f) => !f.folder).map((f) => f.name) }; }],
  ["Dropbox", async () => { const c = fakeDropbox(); vi.stubGlobal("fetch", c.handler); await secrets.set("cloud:dropbox:refresh", "r"); return { store: dropboxStore(), keys: () => [...c.files.keys()] }; }],
  ["OneDrive", async () => { const c = fakeOneDrive(); vi.stubGlobal("fetch", c.handler); return { store: onedriveStore(), keys: () => [...c.files.keys()] }; }],
];
describe.each(clouds)("%s", (_n, open) => {
  it("reads what it wrote, and refuses to write over a version it hasn't seen", async () => {
    const { store, keys } = await open(), p = "shards/notes/א-1.enc";
    expect(await store.get(p)).toBeNull();
    const one = await store.put(p, enc("אחת"), null); expect(dec((await store.get(p))!.bytes)).toBe("אחת"); expect((await store.get(p))!.tag).toBe(one);
    await expect(store.put(p, enc("x"), null)).rejects.toBeInstanceOf(CloudConflict);
    const two = await store.put(p, enc("שתיים"), one); expect(two).not.toBe(one);
    await expect(store.put(p, enc("x"), one)).rejects.toBeInstanceOf(CloudConflict);
    expect(dec((await store.get(p))!.bytes)).toBe("שתיים");
    await store.putOnce("blobs/aa.enc", enc("b")); await store.putOnce("blobs/aa.enc", enc("c")); expect(dec((await store.get("blobs/aa.enc"))!.bytes)).toBe("b");
    await store.remove("blobs/aa.enc"); expect(await store.get("blobs/aa.enc")).toBeNull(); await store.remove("blobs/aa.enc"); expect(keys()).toHaveLength(1);
  });
});

describe("Google Drive, which never refuses a write", () => {
  const open = async () => (await clouds[0][1]()).store;
  it("notices that another device wrote between its look and its write", async () => {
    const store = await open(), tag = await store.put("shards/tasks.enc", enc("1"), null);
    drive.hooks.before = (kind) => { if (kind === "patch") { drive.hooks.before = undefined; drive.named("tasks.enc")[0].revs.push({ id: "theirs", data: enc("2") }); } };
    await expect(store.put("shards/tasks.enc", enc("3"), tag)).rejects.toBeInstanceOf(CloudConflict);
  });
  it("the same file made twice at one moment: the older stays, and ours is written again", async () => {
    const store = await open(); await store.put("manifest.json", enc("{}"), null); const parent = drive.named("manifest.json")[0].parent;
    drive.hooks.before = (kind, name) => { if (kind === "create" && name === "x.enc") { drive.hooks.before = undefined; drive.add("x.enc", parent, false, enc("theirs")); } };
    await expect(store.put("x.enc", enc("ours"), null)).rejects.toBeInstanceOf(CloudConflict);
    expect(drive.named("x.enc")).toHaveLength(1); expect(dec((await store.get("x.enc"))!.bytes)).toBe("theirs");
  });
  it("one set of folders, also when two devices make them together, files go up at once, or Drive fails for a moment", async () => {
    const store = await open();
    drive.hooks.before = (kind, name) => { if (kind === "folder" && name === "v2") { drive.hooks.before = undefined; drive.add("v2", drive.named("Sync")[0].id, true); } };
    await Promise.all(["a", "b", "c"].map((n) => store.put(`shards/notes/${n}.enc`, enc(n), null)));
    let failures = 2; drive.hooks.fail = (u) => (failures && /mimeType/.test(decodeURIComponent(u)) ? (failures--, json({}, 503)) : null);
    await driveStore().put("shards/d.enc", enc("d"), null);
    for (const n of ["Havruta", "Sync", "v2", "shards", "notes"]) expect(drive.named(n), n).toHaveLength(1);
  });
  it("a folder deleted while the app was open is made again", async () => {
    const ids: string[] = [], store = (await open(), driveStore({ get: async () => ids.at(-1), set: async (id) => { ids.push(id); } })); await store.put("shards/a.enc", enc("a"), null);
    drive.files.clear(); expect(await store.get("shards/a.enc")).toBeNull(); await store.put("shards/a.enc", enc("b"), null);
    expect(dec((await store.get("shards/a.enc"))!.bytes)).toBe("b"); expect(drive.named("Havruta")).toHaveLength(1); expect(ids).toHaveLength(2);
  });
});
it("waits when asked to slow down, and passes other errors on", async () => {
  const waits: number[] = []; let n = 0;
  expect((await polite(async () => (n++ ? json({}) : json({}, 429, { "retry-after": "3" })), async (ms) => { waits.push(ms); })).status).toBe(200); expect(waits).toEqual([3000]);
  expect((await polite(async () => json({}, 403), async () => { throw new Error("waited"); })).status).toBe(403);
});
