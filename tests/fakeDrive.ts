/** Google Drive in memory, as its documentation says: names may repeat, a list hides what is in the trash, trashing a folder takes what is in it along. */
import { vi } from "vitest";
export interface Node { id: string; up: string; name: string; data?: Blob; v: number; made: number; props?: Record<string, string>; trashed?: true }
const FOLDER = "application/vnd.google-apps.folder", reply = (x: unknown, status = 200) => { const b = x instanceof Blob ? x : new Blob([JSON.stringify(x)]); return { ok: status < 300, status, headers: new Headers(), blob: async () => b, text: () => b.text(), json: async () => JSON.parse(await b.text()), arrayBuffer: () => b.arrayBuffer() } as unknown as Response; };
export class FakeDrive {
  nodes = new Map<string, Node>(); private seq = 0; now = () => Date.now(); log: string[] = [];
  /** Runs before a request, to break it or to let another device in. */ before?: (what: string) => void | Promise<void>;
  add(up: string, name: string, data?: Blob, props?: Record<string, string>) { const n: Node = { id: `id${++this.seq}`, up, name, data, v: this.now(), made: this.seq, props }; this.nodes.set(n.id, n); return n; }
  live = (n?: Node): boolean => !!n && !n.trashed && (n.up === "root" || this.live(this.nodes.get(n.up)));
  path = (n: Node): string => (this.nodes.get(n.up) ? `${this.path(this.nodes.get(n.up)!)}/${n.name}` : n.name);
  /** What the student sees in Havruta/Notebooks. */
  tree(root = "Havruta/Notebooks/") { return [...this.nodes.values()].filter((n) => this.live(n)).map((n) => this.path(n) + (n.data ? "" : "/")).filter((p) => p.startsWith(root) && p !== root).map((p) => p.slice(root.length)).sort(); }
  at(path: string) { return [...this.nodes.values()].find((n) => this.live(n) && this.path(n) === `Havruta/Notebooks/${path}`); }
  trash() { return [...this.nodes.values()].filter((n) => n.trashed).map((n) => n.name).sort(); }
  async out(n: Node) { const text = n.data ? new Uint8Array(await n.data.arrayBuffer()) : null, when = new Date(n.v).toISOString(); return { id: n.id, name: n.name, parents: [n.up], version: String(n.v), modifiedTime: when, createdTime: new Date(1e12 + n.made * 1000).toISOString(), appProperties: n.props, trashed: !this.live(n), ...(text ? { mimeType: n.data!.type || "text/markdown", size: String(text.length), md5Checksum: `md5-${text.reduce((a, b) => (Math.imul(a, 31) + b) >>> 0, 7)}-${text.length}` } : { mimeType: FOLDER }) }; }
  async fetch(u: string | URL, o: RequestInit = {}): Promise<Response> {
    const url = new URL(String(u)), m = o.method ?? "GET", id = url.pathname.match(/files\/([^/]+)/)?.[1], n = id ? this.nodes.get(id) : undefined; this.log.push(`${m} ${url.pathname}`); await this.before?.(`${m} ${url.pathname}`);
    if (url.pathname.endsWith("/about")) return reply({ user: { emailAddress: "a@b.c" } });
    if (id && !n) return reply({}, 404);
    if (url.pathname.startsWith("/upload")) {
      if (m === "PATCH") { n!.data = o.body as Blob; if (typeof o.body === "string") n!.data = new Blob([o.body]); n!.v = Math.max(n!.v + 1, this.now()); return reply({ id }); }
      const all = new Uint8Array(await (o.body as Blob).arrayBuffer()), raw = new TextDecoder("latin1").decode(all), mark = raw.slice(0, raw.indexOf("\r\n")), a = raw.indexOf("\r\n\r\n") + 4, b = raw.indexOf(`\r\n${mark}`, a), c = raw.indexOf("\r\n\r\n", b) + 4, d = raw.indexOf(`\r\n${mark}--`, c), j = JSON.parse(new TextDecoder().decode(all.slice(a, b)));
      return reply({ id: this.add(j.parents[0], j.name, new Blob([all.slice(c, d)], { type: raw.slice(b, c).match(/content-type: (.*?)\r/)?.[1] }), j.appProperties).id });
    }
    if (n && m === "GET") return url.searchParams.get("alt") ? reply(n.data!) : reply(await this.out(n));
    if (n && m === "DELETE") { this.nodes.delete(n.id); return reply({}, 204); }
    if (n) { const j = JSON.parse(String(o.body)); if (j.name) n.name = j.name; if (j.trashed) n.trashed = true; if (j.appProperties) n.props = Object.fromEntries(Object.entries({ ...n.props, ...j.appProperties }).filter(([, v]) => v !== null)) as never; const to = url.searchParams.get("addParents"); if (to) n.up = to; return reply(await this.out(n)); }
    if (m === "POST") { const j = JSON.parse(String(o.body)); return reply(await this.out(this.add(j.parents?.[0] ?? "root", j.name))); }
    const q = url.searchParams.get("q") ?? "", name = q.match(/name='(.*?)' and/)?.[1], up = q.match(/'([^']+)' in parents/)?.[1], prop = q.match(/key='(.*?)' and value='(.*?)'/), mime = q.match(/mimeType='(.*?)'/)?.[1];
    const hits = [...this.nodes.values()].filter((x) => this.live(x) && (!name || x.name === name) && (!up || x.up === up) && (!prop || x.props?.[prop[1]] === prop[2]) && (!mime || (mime === FOLDER ? !x.data : x.data?.type === mime)));
    return reply({ files: await Promise.all(hits.map((x) => this.out(x))) });
  }
  stub() { vi.stubGlobal("fetch", (u: string | URL, o?: RequestInit) => this.fetch(u, o)); }
}
