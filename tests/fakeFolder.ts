/** A folder in memory with the parts of the File System Access API that are used. */
let clock = 1000;
const enc = new TextEncoder(), dec = new TextDecoder();
export class F {
  kind = "file" as const; mtime = ++clock; bytes: Uint8Array;
  constructor(public name: string, b: Uint8Array | string = "") { this.bytes = typeof b === "string" ? enc.encode(b) : b; }
  get text() { return dec.decode(this.bytes); }
  async getFile() { return new File([this.bytes as BlobPart], this.name, { lastModified: this.mtime }); }
  async createWritable() { let next: Uint8Array = new Uint8Array(); return { write: async (b: Blob | string) => { next = typeof b === "string" ? enc.encode(b) : new Uint8Array(await b.arrayBuffer()); }, close: async () => { this.bytes = next; this.mtime = ++clock; }, abort: async () => {} }; }
  edit(b: Uint8Array | string) { this.bytes = typeof b === "string" ? enc.encode(b) : b; this.mtime = ++clock; }
}
export class D {
  kind = "directory" as const; kids = new Map<string, D | F>();
  constructor(public name: string) {}
  async *values() { yield* [...this.kids.values()]; }
  private miss() { return Object.assign(new Error("missing"), { name: "NotFoundError" }); }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { let d = this.kids.get(n); if (!d && o?.create) this.kids.set(n, (d = new D(n))); if (!(d instanceof D)) throw this.miss(); return d; }
  async getFileHandle(n: string, o?: { create?: boolean }) { let f = this.kids.get(n); if (!f && o?.create) this.kids.set(n, (f = new F(n))); if (!(f instanceof F)) throw this.miss(); return f; }
  async removeEntry(n: string) { const k = this.kids.get(n); if (!k) throw this.miss(); if (k instanceof D && k.kids.size) throw Object.assign(new Error("full"), { name: "InvalidModificationError" }); this.kids.delete(n); }
  put(path: string, b: Uint8Array | string) { const p = path.split("/"), name = p.pop()!, d = this.dir(p.join("/")), f = new F(name, b); d.kids.set(name, f); return f; }
  dir(path: string) { let d: D = this; for (const x of path ? path.split("/") : []) { if (!d.kids.has(x)) d.kids.set(x, new D(x)); d = d.kids.get(x) as D; } return d; }
  /** What Explorer or Finder does: the same file or folder, elsewhere. */
  shift(from: string, to: string) { const a = from.split("/"), n = a.pop()!, src = this.dir(a.join("/")), k = src.kids.get(n)!; src.kids.delete(n); const b = to.split("/"), m = b.pop()!; k.name = m; this.dir(b.join("/")).kids.set(m, k); }
  /** Files, and empty folders with a slash at the end. */
  all(pre = ""): string[] { return [...this.kids.values()].flatMap((k) => (k instanceof D ? (k.kids.size ? k.all(`${pre}${k.name}/`) : [`${pre}${k.name}/`]) : [pre + k.name])).sort(); }
  at(path: string) { return path.split("/").reduce<D | F>((d, x) => (d as D).kids.get(x)!, this) as F; }
}
