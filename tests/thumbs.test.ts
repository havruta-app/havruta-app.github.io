// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { beforeEach, expect, it, vi } from "vitest";
import { db } from "../src/db/db";
import type { MyFile } from "../src/notes/myFiles";
import { thumbOf } from "../src/notes/thumbs";

vi.stubGlobal("Blob", NodeBlob); // the one fake-indexeddb can copy
vi.stubGlobal("Response", class { constructor(private b: Blob) {} blob = async () => this.b; clone = () => this; });
const drawn: string[] = [];
const bring = vi.hoisted(() => vi.fn());
vi.mock("../src/sync/bring", () => ({ bringPage: bring }));
vi.mock("../src/study/pdfjs", () => ({ openPdf: async (b: Uint8Array) => ({ destroy: async () => {}, promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }), render: () => { drawn.push(new TextDecoder().decode(b)); return { promise: Promise.resolve() }; } }) }) }) }));
const kept = new Map<string, Response>();
beforeEach(async () => {
  await db.myFiles.clear(); drawn.length = 0; kept.clear(); bring.mockReset();
  vi.stubGlobal("caches", { open: async () => ({ match: async (k: string) => kept.get(k)?.clone(), put: async (k: string, r: Response) => { kept.set(k, r); }, keys: async () => [...kept.keys()].map((url) => ({ url })), delete: async (k: { url: string }) => kept.delete(k.url) }) });
  HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {} })) as never; HTMLCanvasElement.prototype.toBlob = function (ok: BlobCallback) { ok(new Blob([drawn.at(-1) ?? ""], { type: "image/jpeg" })); };
});
const page = (text: string, o: Partial<MyFile> = {}): MyFile => { const blob = new Blob([text], { type: "application/pdf" }); return { id: "p1", courseId: "general", name: "דף.pdf", kind: "pdf", paper: "lines", size: blob.size, addedAt: 5, lastModified: 5, source: "import", blob, ...o } as MyFile; };
const row = (f: MyFile) => ({ id: f.id, kind: f.kind, at: f.edited ?? f.addedAt, ver: `${f.size}.${f.lastModified ?? 0}`, paper: f.paper });
const shot = async (f: Parameters<typeof thumbOf>[0]) => (await thumbOf(f, () => false))?.text();

it("a page that a sync filled in later, with the same date, gets a new picture; the old one goes", async () => {
  const empty = page("empty"); await db.myFiles.put(empty); expect(await shot(row(empty))).toBe("empty"); expect(await shot(row(empty))).toBe("empty"); expect(drawn).toHaveLength(1); // kept
  const full = page("with ink", { lastModified: 9 }); await db.myFiles.put(full); expect(await shot(row(full))).toBe("with ink"); expect(drawn).toHaveLength(2); expect(kept.size).toBe(1);
});
it("a page that is still only in the cloud comes for its picture; a PDF of a course doesn't", async () => {
  const f = page("from the tablet"); bring.mockResolvedValue(f); expect(await shot({ ...row(f), far: true })).toBe("from the tablet"); expect(bring).toHaveBeenCalledWith("p1");
  bring.mockClear(); expect(await shot({ ...row(f), id: "p2", paper: undefined, far: true })).toBeUndefined(); expect(bring).not.toHaveBeenCalled(); bring.mockRejectedValue(new Error("Failed to fetch")); expect(await shot({ ...row(f), id: "p3", far: true })).toBeUndefined();
});
