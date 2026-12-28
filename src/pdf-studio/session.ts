/**
 * One open PDF: its pages, marks, history and saving. It outlives the screen for a while, so going to split view, to
 * another tab or to full screen keeps what can be undone.
 *
 * Saving has two steps. Within a second of a change the marks are kept on the device. When the hand rests for a few
 * seconds (or at once with Ctrl+S, on closing and when the app goes to the background) they are written into the file.
 */
import { liveQuery } from "dexie";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { db } from "../db/db";
import { diskSoon } from "../notes/disk";
import type { MyFile } from "../notes/myFiles";
import { openPdf } from "../study/pdfjs";
import { asPictures, bake, rasters, read } from "./bake";
import { readyMath } from "./engine/mathCanvas";
import { commit, newId, redo, round, undo, type Assets, type Doc, type History, type Obj, type Page } from "./engine/model";
import { changedOutside, putBeside, putOnDisk, takeDisk, type Put } from "./disk";
import { bytesOf, draftDone, dropDraft, keepAsset, keepBase, hasBase, keepDraft, pdfBlob, stampOf, tidy, waiting } from "./store";

export type Save = "idle" | "draft" | "kept" | "saving" | "saved" | "error" | "clash" | "ask";
export interface Source {
  /** The record it is, or becomes with the first change (a Moodle file). */
  id: string; name: string; courseId: string;
  /** The bytes of a file that has no record yet. */
  load?: () => Promise<Blob>;
}
export interface View { ready: boolean; error: null | "open" | "password" | "gone"; history: History; save: Save; savedAt: number; name: string; /** Your copy of a course file. */ rec: boolean; tick: number; pictures: boolean; /** Its path in the folder on this computer, or its name when it was chosen by itself. */ disk: string }

let cloud = 0;
const DRAFT_MS = 800, BAKE_MS = 4000, BAKE_MAX = 30_000;
const EMPTY: Doc = { v: 1, pages: [] };

export class Session {
  view: View = { ready: false, error: null, history: { doc: EMPTY, undo: [], redo: [] }, save: "idle", savedAt: 0, name: "", rec: false, tick: 0, pictures: false, disk: "" };
  pdf: PDFDocumentProxy | null = null;
  pics = new Map<string, HTMLCanvasElement>();
  assets: Assets = {};
  /** Set when the file changed outside while there are marks that are not in it: the screen asks what to do. */
  clash: MyFile | null = null;
  /** The other version is the file on the computer. */ onDisk = false;
  private base: Uint8Array | null = null;
  private task: PDFDocumentLoadingTask | null = null;
  private subs = new Set<() => void>();
  private stamp = ""; private based = false;
  /** The marks as they are in the file. */ private inFile: Doc | null = null; private inDraft: Doc | null = null;
  private t1 = 0; private t2 = 0; private first = 0; private job: Promise<void> | null = null;
  users = 0; private live = true;
  private watch: { unsubscribe(): void };
  constructor(readonly src: Source) {
    this.view.name = src.name; void this.open();
    this.watch = liveQuery(() => db.myFiles.get(src.id)).subscribe({ next: () => void this.refresh(), error: () => {} }); // a sync or a folder that was read again
  }

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  get = () => this.view;
  private set(p: Partial<View>) { this.view = { ...this.view, ...p }; this.subs.forEach((f) => f()); }
  get doc() { return this.view.history.doc; }
  get id() { return this.src.id; }

  private async open() {
    try {
      let rec = await db.myFiles.get(this.id);
      const out = rec && (await changedOutside(rec).catch(() => null)), held = rec && (rec.disk?.wait || !!(await waiting(this.id)));
      if (rec && out && !held) rec = await takeDisk(rec, out); // only the file changed: it is simply newer
      const blob = rec?.blob ?? (await this.src.load?.());
      if (!blob) return this.set({ error: "gone" });
      const draft = rec ? await waiting(this.id) : null;
      this.stamp = rec ? stampOf(rec) : "";
      if (draft) {
        await this.show(draft.base, draft.doc, draft.assets, true);
        // The file was replaced from outside while marks were waiting: neither is thrown away.
        if (rec && out) this.other(rec, out); else if (rec && draft.stamp && draft.stamp !== this.stamp) { this.clash = rec; this.onDisk = false; this.set({ save: "clash" }); } else this.later();
      } else { const o = await read(await bytesOf(blob)); await this.show(o.base, o.doc, o.assets, false); if (rec && out && held) this.other(rec, out); else if (rec?.disk?.wait) void this.allow(false); }
      this.set({ rec: !!rec, name: rec?.name ?? this.src.name, savedAt: rec?.edited ?? 0, disk: where(rec) });
    } catch (e) {
      if (!this.live) return;
      const name = (e as Error).name; console.warn("pdf studio", name);
      this.set({ error: name === "PasswordException" ? "password" : "open" });
    }
  }
  private async show(base: Uint8Array | null, doc: Doc | null, assets: Assets, based: boolean) {
    const was = this.task; let pdf: PDFDocumentProxy | null = null;
    if (base) { this.task = await openPdf(base.slice()); pdf = await this.task.promise; } else this.task = null;
    if (!doc) {
      const pages: Page[] = [];
      for (let i = 0; i < pdf!.numPages; i += 24) pages.push(...(await Promise.all(Array.from({ length: Math.min(24, pdf!.numPages - i) }, async (_, k) => { const v = (await pdf!.getPage(i + k + 1)).getViewport({ scale: 1 }); return { id: newId(), src: i + k, w: round(v.width), h: round(v.height), rot: 0, objs: [] }; }))));
      doc = { v: 1, pages };
    }
    if (!this.live) { void this.task?.destroy(); return; }
    this.pics.clear(); this.assets = assets;
    await Promise.all(Object.entries(assets).map(([a, b]) => this.picture(a, b)));
    this.base = base; this.pdf = pdf; this.based = based; this.inFile = based ? null : doc; this.inDraft = doc;
    this.set({ ready: true, error: null, history: { doc, undo: [], redo: [] }, tick: this.view.tick + 1 });
    void was?.destroy();
    void readyMath(doc.pages.flatMap((p) => p.objs).flatMap((o) => (o.k === "math" ? [o] : []))).then((m) => { if (m.length) this.set({ tick: this.view.tick + 1 }); });
    void document.fonts?.load("600 14px Plex").catch(() => null);
  }
  private async picture(a: string, bytes: Uint8Array) {
    const im = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/jpeg" })).catch(() => null); if (!im) return;
    const cv = document.createElement("canvas"); cv.width = im.width; cv.height = im.height; cv.getContext("2d")!.drawImage(im, 0, 0); im.close(); this.pics.set(a, cv);
  }
  /** Adds a picture (JPEG bytes). Returns its id. */
  async addAsset(bytes: Uint8Array): Promise<string> {
    const a = newId(); this.assets = { ...this.assets, [a]: bytes }; await this.picture(a, bytes);
    if (this.based) await keepAsset(this.id, a, bytes);
    return a;
  }

  /* ---------- changes ---------- */
  edit(doc: Doc) { this.put(commit(this.view.history, doc)); }
  undo() { this.put(undo(this.view.history)); }
  redo() { this.put(redo(this.view.history)); }
  private put(h: History) {
    if (h === this.view.history) return;
    const math = h.doc.pages.flatMap((p) => p.objs).filter((o: Obj) => o.k === "math");
    this.set({ history: h, ...(this.view.save === "clash" ? {} : { save: "draft" as const }) });
    if (math.length) void readyMath(math as { tex: string; c: string }[]).then(() => this.set({ tick: this.view.tick + 1 }));
    this.later();
  }
  private later() {
    clearTimeout(this.t1); this.t1 = window.setTimeout(() => void this.keep(), DRAFT_MS);
    if (this.view.save === "clash" || this.view.save === "ask") return;
    this.first ||= Date.now(); clearTimeout(this.t2);
    this.t2 = window.setTimeout(() => void this.save(), Math.max(0, Math.min(BAKE_MS, this.first + BAKE_MAX - Date.now())));
  }
  get dirty() { return this.view.ready && this.doc !== this.inFile; }

  /** Step one: the marks on this device. */
  async keep(): Promise<void> {
    clearTimeout(this.t1); const doc = this.doc;
    if (!this.dirty || doc === this.inDraft) return;
    try {
      if (!(await db.myFiles.get(this.id))) await this.adopt();
      if (this.based && this.base && !(await hasBase(this.id))) this.based = false;
      if (!this.based) { await keepBase(this.id, this.base, this.assets); this.based = true; }
      await keepDraft(this.id, doc, this.stamp); this.inDraft = doc;
      if (this.view.save === "draft" && this.doc === doc) this.set({ save: "kept" });
    } catch (e) { console.warn("pdf draft", (e as Error).name); this.set({ save: "error" }); }
  }
  /** A course file becomes the student's own copy with the first change. */
  private async adopt() {
    const base = pdfBlob(this.base ?? new Uint8Array()), now = Date.now();
    const rec: MyFile = { id: this.id, courseId: this.src.courseId, name: this.src.name, mime: "application/pdf", size: base.size, kind: "pdf", blob: base, source: "import", addedAt: now, lastModified: now };
    await db.myFiles.put(rec); this.stamp = stampOf(rec); this.set({ rec: true });
  }

  /** Step two: the marks in the file. */
  save(): Promise<void> {
    clearTimeout(this.t2);
    if (this.job) return this.job.then(() => (this.dirty && this.view.save !== "error" && this.view.save !== "clash" ? this.save() : undefined));
    if (!this.dirty || this.view.save === "clash") return Promise.resolve();
    this.job = this.write().finally(() => { this.job = null; if (this.dirty && this.view.save === "draft") this.later(); });
    return this.job;
  }
  /** The file as it is now, for sharing. */
  async bytes(): Promise<Uint8Array> {
    const doc = this.doc;
    if (doc === this.inFile) { const r = await db.myFiles.get(this.id); if (r) return bytesOf(r.blob); if (this.base) return this.base; }
    const job = { doc, assets: this.assets, rasters: await rasters(doc, (a) => this.pics.get(a)) };
    try { return await bake({ ...job, base: this.base }); }
    catch (e) {
      if (!this.base) throw e;
      this.base = await asPictures(this.base); this.based = false; this.set({ pictures: true }); // locked against changes, or damaged
      return bake({ ...job, base: this.base });
    }
  }
  private async write() {
    this.first = 0; const doc = this.doc; this.set({ save: "saving" });
    try {
      await this.keep();
      const bytes = await this.bytes(), rec = await db.myFiles.get(this.id);
      if (!rec) throw new Error("GONE");
      if (stampOf(rec) !== this.stamp) { this.clash = rec; this.set({ save: "clash" }); return; }
      const r = await putOnDisk(rec, pdfBlob(bytes));
      if (r.k === "clash") { this.other(rec, r.file); return; }
      await this.store(rec, bytes, doc, r);
    } catch (e) { console.warn("pdf save", (e as Error).message); this.set({ save: "error" }); }
  }
  /** The file on the computer is not the one these marks were made on. */
  private other(rec: MyFile, file: File) { this.clash = { ...rec, blob: file, size: file.size, lastModified: file.lastModified }; this.onDisk = true; this.set({ save: "clash" }); }
  private async store(rec: MyFile, bytes: Uint8Array, doc: Doc, r: Put) {
    const now = Date.now(), blob = pdfBlob(bytes), known = rec.disk ?? (rec.source === "folder" ? { size: rec.size, mod: rec.lastModified ?? 0 } : undefined), late = r.k === "ask" || r.k === "away";
    const next: MyFile = { ...rec, blob, size: r.k === "ok" ? r.size : blob.size, lastModified: r.k === "ok" ? r.mod : now, edited: now, ...(r.k === "ok" ? { disk: r.disk } : late && known ? { disk: { ...known, wait: true as const } } : {}) };
    // Renamed or moved to another folder while the file was being made: that stays, and the file on the disk is written again.
    await db.transaction("rw", db.myFiles, async () => { const cur = await db.myFiles.get(this.id); if (cur) { for (const k of ["name", "courseId", "notebookId", "dir"] as const) (next as Partial<Record<typeof k, string>>)[k] = cur[k]; if (cur.disk?.path && cur.disk.path !== rec.disk?.path) next.disk = { ...cur.disk, wait: true }; } await db.myFiles.put(next); });
    this.stamp = stampOf(next); this.inFile = doc;
    if (this.doc === doc) { await draftDone(this.id, this.stamp); this.inDraft = doc; } else await keepDraft(this.id, this.doc, this.stamp);
    this.set({ save: this.doc !== doc ? "draft" : late ? "ask" : "saved", savedAt: now, disk: where(next) });
    clearTimeout(cloud); cloud = window.setTimeout(() => void import("../cloud").then((m) => m.pdfsSoon()).catch((e) => console.warn("pdf cloud", (e as Error).message)), 15_000); diskSoon(this.id);
  }
  /** What is kept here goes into the file on the computer. From a click, the browser may ask for permission. */
  async allow(ask = true) {
    if (this.dirty) await this.save();
    const rec = await db.myFiles.get(this.id); if (!rec || this.view.save === "clash") return;
    const r = await putOnDisk(rec, rec.blob, { ask });
    if (r.k === "clash") return this.other(rec, r.file);
    if (r.k !== "ok") { if (!this.dirty) this.set({ save: "ask" }); return; }
    const next = { ...rec, disk: r.disk, size: r.size, lastModified: r.mod }; await db.myFiles.put(next);
    if (this.stamp === stampOf(rec)) this.stamp = stampOf(next);
    if (!this.dirty) { await draftDone(this.id, this.stamp); this.set({ save: "saved", disk: where(next) }); }
  }

  /** Two versions: keep mine in a file of its own, write mine over the other, or take the other one. */
  async settle(how: "copy" | "mine" | "theirs"): Promise<string> {
    const other = this.clash ?? (await db.myFiles.get(this.id)), disk = this.onDisk; let id = this.id;
    if (how === "mine") {
      if (!other) return id;
      if (disk) {
        const rec = (await db.myFiles.get(id))!, bytes = await this.bytes(), doc = this.doc, r = await putOnDisk(rec, pdfBlob(bytes), { ask: true, force: true });
        this.clash = null; this.onDisk = false; await this.store(rec, bytes, doc, r); return id;
      }
      this.clash = null; this.stamp = stampOf(other); this.set({ save: "draft" });
      if (this.dirty) await this.save(); else this.set({ save: "saved" }); return id;
    }
    if (how === "copy" && other) {
      const { freeTitle } = await import("../notes/tree"), bytes = await this.bytes(), blob = pdfBlob(bytes), now = Date.now(), bare = other.name.replace(/\.pdf$/i, "");
      const names = (await db.myFiles.where("courseId").equals(other.courseId).toArray()).map((f) => f.name.replace(/\.pdf$/i, ""));
      const beside = disk ? await putBeside(other, blob).catch(() => ({})) : {};
      id = crypto.randomUUID(); await db.myFiles.put({ id, courseId: other.courseId, notebookId: other.notebookId, dir: other.dir, name: `${freeTitle(bare, names)}.pdf`, mime: "application/pdf", kind: "pdf", size: blob.size, blob, text: other.text, source: "import", addedAt: now, lastModified: now, edited: now, ...beside });
    }
    this.clash = null; this.onDisk = false; await dropDraft(this.id);
    if (disk && other) { const rec = await db.myFiles.get(this.id); if (rec) await takeDisk(rec, other.blob as File); }
    this.set({ ready: false, save: "idle" }); await this.open();
    return id;
  }
  /** The file may have been replaced while nobody was looking (a folder read again, a sync). */
  refresh(disk = false): Promise<void> { return (this.looking = this.looking.then(() => this.look(disk)).catch(() => {})); }
  private looking: Promise<void> = Promise.resolve();
  private async look(disk: boolean) {
    if (!this.live || !this.view.ready || this.dirty || this.job || this.view.save === "clash") return; let r = await db.myFiles.get(this.id);
    if (r && disk) { const out = await changedOutside(r).catch(() => null); if (this.dirty || this.job) return; if (out) { if (r.disk?.wait) return this.other(r, out); r = await takeDisk(r, out); } }
    if (r && this.stamp && stampOf(r) !== this.stamp && !this.dirty) { await dropDraft(this.id); this.stamp = ""; await this.open(); }
  }
  /** Leaving: everything into the file, now. */
  async flush() { await this.keep(); await this.save(); }
  close() { this.live = false; if (this.based && !this.dirty) void dropDraft(this.id); clearTimeout(this.t1); clearTimeout(this.t2); void this.task?.destroy(); this.watch.unsubscribe(); this.subs.clear(); }
}

const where = (r?: MyFile | null) => (r?.source === "folder" ? r.path : r?.disk && (r.disk.path ?? r.name)) ?? "";

/* ---------- the open files ---------- */
const open = new Map<string, Session>();
const KEEP = 3;
/** The session of a file, opened when it is not. Call the function it returns when the screen goes. */
export function use(src: Source): { s: Session; leave: () => void } {
  let s = open.get(src.id);
  if (s?.view.error) { s.close(); open.delete(src.id); s = undefined; }
  if (!s) open.set(src.id, (s = new Session(src))); else { open.delete(src.id); open.set(src.id, s); void s.refresh(true); } // newest last
  s.users++; const mine = s; let left = false;
  return { s, leave: () => {
    if (left) return; left = true; mine.users--;
    void mine.flush().finally(() => {
      const idle = [...open].filter(([, x]) => !x.users && !x.dirty);
      for (const [id, x] of idle.slice(0, Math.max(0, open.size - KEEP))) { x.close(); open.delete(id); }
    });
  } };
}
if (typeof document !== "undefined") {
  setTimeout(() => void tidy().catch(() => {}), 8000);
  // Going to another program and back: what is waiting is written, and a file that was changed there is read again.
  document.addEventListener("visibilitychange", () => { for (const s of open.values()) void (document.visibilityState === "hidden" ? s.flush() : s.refresh(true)); });
  addEventListener("focus", () => { for (const s of open.values()) void s.refresh(true); });
  addEventListener("pagehide", () => { for (const s of open.values()) void s.keep(); });
}
export const openSession = (id: string) => open.get(id);
