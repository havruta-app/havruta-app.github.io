import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/cloud/secrets", () => ({ secrets: { get: async () => "r", set: async () => {}, remove: async () => {} } }));
vi.mock("@azure/msal-browser", () => ({ PublicClientApplication: class { initialize = async () => {}; getAllAccounts = () => [{ username: "u" }]; getActiveAccount = () => ({ username: "u" }); setActiveAccount() {} acquireTokenSilent = async () => ({ accessToken: "t" }); handleRedirectPromise = async () => null; }, InteractionRequiredAuthError: class extends Error {} }));
import { adoptToken } from "../src/cloud/gdrive";
import type { CloudPlace } from "../src/cloud/types";
import { db, setKV } from "../src/db/db";
import { cloudStore } from "../src/notes/cloudBooks";
import { drivePlace, dropboxPlace, onedrivePlace } from "../src/notes/cloudPlaces";

interface N { id: string; up: string; name: string; data?: string; v: number; props?: Record<string, string>; bin?: true }
let nodes: Map<string, N>, seq = 0, log: string[] = [];
const reply = (x: unknown, status = 200) => new Response(typeof x === "string" ? x : JSON.stringify(x), { status }), when = (n: N) => new Date(1e12 + n.v * 1000).toISOString();
const add = (up: string, name: string, data?: string): N => { const n = { id: `id${++seq}`, up, name, data, v: ++seq }; nodes.set(n.id, n); return n; };
const path = (n: N): string => (nodes.get(n.up) ? `${path(nodes.get(n.up)!)}/${n.name}` : `/${n.name}`), find = (p: string) => [...nodes.values()].find((n) => path(n).toLowerCase() === p.toLowerCase());
const text = (b: unknown) => (b instanceof Blob ? b.text() : Promise.resolve(String(b ?? "")));

/* Only what the documentation of each service says about the calls that are used. */
const drive = async (url: URL, o: RequestInit) => {
  const D = "application/vnd.google-apps.folder", out = (n: N) => ({ id: n.id, name: n.name, parents: [n.up], modifiedTime: when(n), createdTime: when(n), appProperties: n.props, trashed: n.bin, ...(n.data === undefined ? { mimeType: D } : { mimeType: "text/markdown", size: String(n.data.length), md5Checksum: `md5${n.data}` }) }), m = o.method ?? "GET", id = url.pathname.match(/files\/([^/]+)/)?.[1];
  if (url.pathname.startsWith("/upload")) {
    if (m === "PATCH") { const n = nodes.get(id!)!; n.data = await text(o.body); n.v = ++seq; return reply({ id: n.id }); }
    const raw = await text(o.body), [meta, body] = raw.split(/\r\n--havruta[\w-]+(?:--)?\r?\n?/).map((x) => x.slice(x.indexOf("\r\n\r\n") + 4)), j = JSON.parse(meta); const n = add(j.parents[0], j.name, body); n.props = j.appProperties; return reply({ id: n.id });
  }
  if (url.pathname.endsWith("/about")) return reply({ user: { emailAddress: "a@b.c" } });
  if (id && m === "GET") { const n = nodes.get(id); return !n ? reply({}, 404) : url.searchParams.get("alt") ? reply(n.data!) : reply(out(n)); }
  if (id) { const n = nodes.get(id)!, j = JSON.parse(String(o.body)); if (j.trashed) n.bin = true; if (j.name) n.name = j.name; if (j.appProperties) n.props = Object.fromEntries(Object.entries({ ...n.props, ...j.appProperties }).filter(([, v]) => v !== null)) as never; const to = url.searchParams.get("addParents"); if (to) { expect(url.searchParams.get("removeParents")).toBe(n.up); n.up = to; } return reply(out(n)); }
  if (m === "POST") { const j = JSON.parse(String(o.body)); return reply(out(add(j.parents?.[0] ?? "root", j.name))); }
  const q = url.searchParams.get("q")!, name = q.match(/name='(.*?)' and/)?.[1], up = q.match(/'([^']+)' in parents/)?.[1]; return reply({ files: [...nodes.values()].filter((n) => (!name || n.name === name) && (!up || n.up === up) && !n.bin).map(out) });
};
const drop = async (url: URL, o: RequestInit) => {
  const out = (n: N) => ({ id: `id:${n.id}`, name: n.name, path_display: path(n).toLowerCase().replace(/[^/]+$/, n.name), path_lower: path(n).toLowerCase(), ".tag": n.data === undefined ? "folder" : "file", ...(n.data === undefined ? {} : { rev: String(n.v), size: n.data.length, server_modified: when(n), content_hash: `h${n.data}` }) }), where = url.pathname.split("/").pop()!;
  if (where === "token") return reply({ access_token: "t", expires_in: 9999 });
  const arg = JSON.parse((o.headers as Record<string, string>)["Dropbox-API-Arg"] ?? String(o.body)), at = (p: string) => (p.startsWith("id:") ? nodes.get(p.slice(3)) : find(p)), dir = (p: string): string => { if (!p) return ""; const n = find(p); return n ? n.id : add(dir(p.split("/").slice(0, -1).join("/")), p.split("/").pop()!).id; }, split = (p: string) => [p.split("/").slice(0, -1).join("/"), p.split("/").pop()!];
  if (where === "list_folder") { const n = at(arg.path); if (!n) return reply({ error_summary: "path/not_found/" }, 409); return reply({ entries: [...nodes.values()].filter((x) => path(x).toLowerCase().startsWith(path(n).toLowerCase()) && (arg.recursive || x.up === n.id)).filter((x) => arg.recursive || x !== n).map(out), cursor: "", has_more: false }); }
  if (where === "download") return reply(at(arg.path)!.data!); if (where === "get_metadata") return at(arg.path) ? reply(out(at(arg.path)!)) : reply({}, 409);
  if (where === "upload") { const n = at(arg.path), [d, name] = split(arg.path), body = await text(o.body); if (arg.mode === "add") { if (n) return reply({ error_summary: "path/conflict" }, 409); return reply(out(add(dir(d), name, body))); } if (String(n!.v) !== arg.mode.update) return reply({ error_summary: "path/conflict" }, 409); n!.data = body; n!.v = ++seq; return reply(out(n!)); }
  if (where === "create_folder_v2") { if (at(arg.path)) return reply({ error_summary: "path/conflict/folder" }, 409); return reply({ metadata: out(nodes.get(dir(arg.path))!) }); }
  if (where === "move_v2") { const n = at(arg.from_path)!, [d, name] = split(arg.to_path); n.up = dir(d); n.name = name; return reply({ metadata: out(n) }); }
  if (where === "delete_v2") { if (!at(arg.path)) return reply({ error_summary: "path_lookup/not_found/" }, 409); nodes.delete(at(arg.path)!.id); return reply({}); } throw new Error(where);
};
const one = async (url: URL, o: RequestInit) => {
  const out = (n: N) => ({ id: n.id, name: n.name, size: n.data?.length ?? 0, lastModifiedDateTime: when(n), cTag: `c${n.v}`, ...(n.data === undefined ? { folder: {} } : { file: {} }), "@microsoft.graph.downloadUrl": `https://dl.test/${n.id}` }), p = decodeURIComponent(url.pathname).replace("/v1.0/me/drive", ""), m = o.method ?? "GET";
  if (url.host === "dl.test") return reply(nodes.get(url.pathname.slice(1))!.data!);
  const app = nodes.get("app") ?? (nodes.set("app", { id: "app", up: "", name: "App", v: 0 }), nodes.get("app")!), by = p.startsWith("/special/approot") ? app : nodes.get(p.split("/")[2].replace(/:$/, "")), name = p.match(/:\/([^:/]+)/)?.[1], kid = by && name ? [...nodes.values()].find((n) => n.up === by.id && n.name.toLowerCase() === name.toLowerCase()) : by;
  if (p.endsWith("/children")) { if (m === "GET") return reply({ value: [...nodes.values()].filter((n) => n.up === by!.id).map(out) }); const j = JSON.parse(String(o.body)); return [...nodes.values()].some((n) => n.up === by!.id && n.name === j.name) ? reply({ error: { code: "nameAlreadyExists" } }, 409) : reply(out(add(by!.id, j.name))); }
  if (p.endsWith("/content")) { const body = await text(o.body); if (!name) { kid!.data = body; kid!.v = ++seq; return reply(out(kid!)); } if (kid && url.searchParams.get("@microsoft.graph.conflictBehavior") === "fail") return reply({ error: { code: "nameAlreadyExists" } }, 409); return reply(out(add(by!.id, name, body))); }
  if (m === "DELETE") { nodes.delete(kid!.id); return new Response(null, { status: 204 }); }
  if (m === "PATCH") { const j = JSON.parse(String(o.body)); kid!.name = j.name; kid!.up = j.parentReference.id; return reply(out(kid!)); }
  return kid ? reply(out(kid)) : reply({}, 404);
};
beforeEach(async () => {
  nodes = new Map(); log = []; await db.kv.clear(); await setKV("settings.dropboxAppKey", "k"); await setKV("settings.msClientId", "k");
  vi.stubGlobal("window", globalThis); vi.stubGlobal("location", new URL("https://x.test/"));
  vi.stubGlobal("fetch", async (u: string | URL, o: RequestInit = {}) => { const url = new URL(String(u)); log.push(`${o.method ?? "GET"} ${url.pathname}`); return url.host.includes("google") ? drive(url, o) : url.host.includes("dropbox") ? drop(url, o) : one(url, o); });
});

describe.each<[string, () => Promise<CloudPlace>]>([["Google Drive", async () => { await adoptToken({ token: "t", exp: Date.now() + 9e6 }); return drivePlace(); }], ["Dropbox", dropboxPlace], ["OneDrive", onedrivePlace]])("notebooks in %s", (name, open) => {
  const under = () => [...nodes.values()].filter((n) => !n.bin).map(path).filter((p) => p.includes("/Notebooks/")).map((p) => p.split("/Notebooks/")[1]).sort();
  it("folders and files are made, listed, changed, moved and taken away", async () => {
    let s = cloudStore(await open()); expect(await s.list()).toEqual({ files: [], dirs: [] });
    await s.mkdir("יומן/שבוע 1"); const e = (await s.put("יומן/שבוע 1/פתק & 1.md", new Blob(["שלום"])))!; expect(under()).toEqual(["יומן", "יומן/שבוע 1", "יומן/שבוע 1/פתק & 1.md"]);
    s = cloudStore(await open()); const l = await s.list(); expect(l.dirs).toEqual(["יומן", "יומן/שבוע 1"]); expect(l.files.map((f) => [f.path, f.ver, f.ref])).toEqual([[e.path, e.ver, e.ref]]); expect(await (await l.files[0].read()).text()).toBe("שלום");
    const w = (await s.put(e.path, new Blob(["חדש"]), l.files[0]))!; expect(w.ref).toBe(e.ref); expect(w.ver).not.toBe(e.ver); expect(await (await w.read()).text()).toBe("חדש");
    const f = [...nodes.values()].find((n) => n.data !== undefined)!; f.data = "אחר"; f.v = ++seq; expect(await s.put(e.path, new Blob(["דורס"]), w)).toBeNull(); expect(f.data).toBe("אחר"); // another device wrote it
    const now = (await s.stat(e.path, e.ref))!, m = await s.move(now, "יומן/ב.md"); expect([m.path, m.ref]).toEqual(["יומן/ב.md", e.ref]); expect(under()).toContain("יומן/ב.md");
    await s.put("יומן/שבוע 1/x.md", new Blob(["x"])); expect(await s.rmdir("יומן/שבוע 1")).toBe(false); const got = await s.moveDir("יומן/שבוע 1", "אחר/כך"); expect(got.map(([a, x]) => [a, x.path])).toEqual([["יומן/שבוע 1/x.md", "אחר/כך/x.md"]]); expect(under()).toEqual(["אחר", "אחר/כך", "אחר/כך/x.md", "יומן", "יומן/ב.md"].sort());
    await s.mkdir("ריקה"); expect(await s.rmdir("ריקה")).toBe(true); s = cloudStore(await open()); expect((await s.list()).dirs).not.toContain("ריקה"); expect(under()).not.toContain("ריקה");
    await s.mkdir("ריקה"); s = cloudStore(await open()); expect((await s.list()).dirs).toContain("ריקה"); expect(under().filter((x) => x === "ריקה")).toHaveLength(1);
    const g = (await s.list()).files.find((f) => f.path === "יומן/ב.md")!; await s.trash!(g); await s.trash!(g); expect(under()).not.toContain("יומן/ב.md"); expect((await cloudStore(await open()).list()).files.map((f) => f.path)).not.toContain("יומן/ב.md");
    const t = (await s.put("t.md", new Blob(["t"]), undefined, "note-1"))!; expect((await cloudStore(await open()).list()).files.find((f) => f.ref === t.ref)!.tag).toBe(name === "Google Drive" ? "note-1" : undefined);
  });
});
it("Drive: two folders of one name are read as one, and two files of one name as two", async () => {
  await adoptToken({ token: "t", exp: Date.now() + 9e6 }); await drivePlace(); const root = [...nodes.values()].find((n) => n.name === "Notebooks")!, a = add(root.id, "A"), b = add(root.id, "A"); add(a.id, "n.md", "1"); add(b.id, "n.md", "2"); add(b.id, "a/b.md", "3");
  const l = await cloudStore(await drivePlace()).list(); expect(l.dirs).toEqual(["A"]); expect(l.files.map((f) => f.path)).toEqual(["A/n.md", "A/n (2).md", "A/a_b.md"]);
});
