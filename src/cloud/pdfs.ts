/**
 * PDFs that were written on, as ordinary .pdf files in the student's own cloud: summaries/<course>/<name>.pdf in the
 * Havruta folder. Off until they turn it on. It goes both ways: a file that changed there (on the computer, in another app)
 * comes back. When both sides changed, both are kept. A file is never deleted in the cloud, and one deleted there stays here.
 * One deleted in Havruta goes from the student's other devices too: the list says so (`dead`), and only the file in the cloud stays.
 * A small list next to the files says which file belongs to which record, so all devices speak of the same one.
 */
import { numbered } from "../util/numbered";
import { db, getKV, setKV } from "../db/db";
import { isDemo } from "../demo/mode";
import type { MyFile } from "../notes/myFiles";
import { CloudConflict, safeFileName, type CloudPdf, type CloudProvider } from "./types";

export const PDFS_ON = "settings.syncPdfs";
export const PDFS_INDEX = "havruta-pdfs.json", MAX_PDF = 40 * 1024 * 1024;
export interface PdfEntry { path: string; courseId: string; at: number; /** Deleted in Havruta. */ dead?: true }
type Index = Record<string, PdfEntry>;
/** The version both sides had after the last sync of this device. `gone`: deleted here, it stays only in the cloud. */
type Seen = Record<string, { rev: string; mod: number; gone?: true; /** The devices agreed on it then. */ told?: number }>;
export interface PdfsState { at: number; count: number; bytes: number; up: number; down: number; copies: number; skipped: number; /** Deleted on another device, and so here. */ gone: number; /** The other devices should look. */ news?: true }
const SAFE_ID = /^[\w-]{8,64}$/, SAFE_PATH = /^[^/\\]{1,130}\/[^/\\]{1,130}\.pdf$/i;
export const seenKey = (p: CloudProvider) => `cloud.pdfs.${p.id}`, STATE = "cloud.pdfs.state";
const clean = (x: Index | undefined): Index => Object.fromEntries(Object.entries(x ?? {}).filter(([id, e]) => SAFE_ID.test(id) && typeof e?.path === "string" && SAFE_PATH.test(e.path) && !e.path.includes("..") && typeof e.courseId === "string" && typeof e.at === "number"));
const join = (a: Index, b: Index) => { const out = { ...a }; for (const [id, e] of Object.entries(b)) if (e.at >= (out[id]?.at ?? 0)) out[id] = e; return out; };

export async function syncPdfs(p: CloudProvider, now = Date.now()): Promise<PdfsState | null> {
  if (isDemo() || !p.listPdfs || !p.putPdf || !p.getPdf || !(await getKV<boolean>(PDFS_ON, false))) return null; await (await import("../sync/device")).mayWrite();
  const r: PdfsState = { at: now, count: 0, bytes: 0, up: 0, down: 0, copies: 0, skipped: 0, gone: 0 };
  const there = new Map((await p.listPdfs()).filter((x) => SAFE_PATH.test(x.path)).map((x) => [x.path.normalize("NFC").toLowerCase(), x]));
  const list = await p.read<Index>(PDFS_INDEX), index = clean(list?.data), mine: Index = {}, seen = { ...(await getKV<Seen>(seenKey(p), {})) };
  const at = (path: string) => there.get(path.normalize("NFC").toLowerCase());
  const { courseName } = await import("../courses/prefs"), { matchCourse } = await import("../notes/folderLink"), courses = (await db.courses.toArray()).map((c) => ({ ...c, alias: courseName(c) }));
  const folderOf = (courseId: string) => Object.values({ ...index, ...mine }).find((e) => e.courseId === courseId)?.path.split("/")[0] ?? safeFileName(courses.find((c) => c.id === courseId)?.alias ?? "Havruta");
  const free = (f: MyFile) => { const dir = folderOf(f.courseId), bare = safeFileName(f.name.replace(/\.pdf$/i, "")); return `${dir}/${numbered(bare, (n) => !!at(`${dir}/${n}`), ".pdf")}`; };
  const send = async (f: MyFile, path: string, old?: CloudPdf) => {
    if (f.size > MAX_PDF) { r.skipped++; return; }
    const x = await p.putPdf!(path, f.blob, old?.ref); there.set(x.path.normalize("NFC").toLowerCase(), x);
    if (index[f.id]?.path !== x.path || index[f.id].dead) mine[f.id] = { path: x.path, courseId: f.courseId, at: now };
    seen[f.id] = { rev: x.rev, mod: f.lastModified ?? 0 }; r.up++;
  };
  const take = async (id: string, x: CloudPdf, courseId: string, was?: MyFile) => {
    if (x.size > MAX_PDF) { r.skipped++; return; }
    const blob = await p.getPdf!(x.ref); if (!blob) return;
    if (!String.fromCharCode(...new Uint8Array(await blob.slice(0, 1024).arrayBuffer())).includes("%PDF")) return;
    const { toMyFile } = await import("../notes/importFiles"), name = was?.name ?? x.path.split("/")[1];
    const rec = await toMyFile(new File([blob], name, { type: "application/pdf", lastModified: x.mod || now }), courseId, { id, kind: "pdf", addedAt: was?.addedAt, dir: was?.dir });
    // The file in the folder on this computer is behind now: it is written when it is opened, after looking at it.
    await db.myFiles.put({ ...rec, ...(was?.disk ? { disk: { ...was.disk, wait: true as const } } : {}) }); seen[id] = { rev: x.rev, mod: rec.lastModified ?? 0 }; r.down++;
  };

  // Files of a linked folder are left out: that folder is already somebody's cloud, or the student's own business.
  const here = new Map((await db.myFiles.filter((f) => f.kind === "pdf" && f.source === "import").toArray()).map((f) => [f.id, f]));
  for (const [id, s] of Object.entries(seen)) if (!here.has(id) && !s.gone) {
    const e = index[id], x = e && at(e.path);
    if (e && !e.dead && !(await db.myFiles.get(id)) && (await db.syncRows.get(["files", `file:${id}`]).then((r) => !r || !!r.deletedAt || !!(r.keep as { here?: boolean } | undefined)?.here))) {
      if (x && x.rev !== s.rev) { delete seen[id]; continue; } // written on somewhere since: that one stays, and comes back
      mine[id] = { ...e, at: Math.max(now, e.at + 1), dead: true };
    }
    seen[id] = { ...s, gone: true, ...(mine[id] ? { told: mine[id].at } : {}) };
  }
  for (const f of here.values()) {
    const e = index[f.id], s = seen[f.id], x = e && at(e.path), changed = !!f.edited && f.lastModified !== s?.mod;
    if (e?.dead) {
      if (s && !s.gone && !changed && (f.edited ?? 0) <= e.at && !(await db.pdfDrafts.where("id").equals(f.id).filter((d) => !d.done).count())) { await db.myFiles.delete(f.id); here.delete(f.id); seen[f.id] = { ...s, gone: true, told: e.at }; r.gone++; continue; }
      mine[f.id] = { path: e.path, courseId: f.courseId, at: Math.max(now, e.at + 1) }; // written on since, or brought back
    }
    if (s?.gone) { delete s.gone; delete s.told; }
    if (!e) { if (f.edited) await send(f, free(f)); continue; }
    if (!x) { if (changed) await send(f, e.path); continue; } // deleted in the cloud: it goes up again only with the next change
    const other = s ? s.rev !== x.rev : x.size !== f.size;
    if (!s && !other) { seen[f.id] = { rev: x.rev, mod: f.lastModified ?? 0 }; continue; } // the same file came here by another way
    if (changed && other) {
      const { freeTitle } = await import("../notes/tree"), bare = f.name.replace(/\.pdf$/i, ""), copy: MyFile = { ...f, id: crypto.randomUUID(), name: `${freeTitle(bare, [...here.values()].filter((y) => y.courseId === f.courseId).map((y) => y.name.replace(/\.pdf$/i, "")))}.pdf`, disk: undefined };
      await db.myFiles.put(copy); await send(copy, free(copy)); await take(f.id, x, f.courseId, f); r.copies++;
    } else if (changed) await send(f, x.path, x);
    else if (other) await take(f.id, x, f.courseId, f);
  }
  for (const [id, s] of Object.entries(seen)) if (s.gone && s.told && !mine[id] && index[id] && !index[id].dead && index[id].at > s.told) delete seen[id]; // brought back on another device
  const known = new Set(Object.values({ ...index, ...mine }).map((e) => e.path.normalize("NFC").toLowerCase()));
  for (const [id, e] of Object.entries(index)) { const x = at(e.path); if (x && !e.dead && !mine[id]?.dead && !here.has(id) && !seen[id]?.gone) await take(id, x, e.courseId); }
  // Put in the folder by the student, from any app.
  for (const [k, x] of [...there]) if (!known.has(k)) {
    const id = crypto.randomUUID(), dir = x.path.split("/")[0], courseId = Object.values(index).find((e) => e.path.split("/")[0] === dir)?.courseId ?? matchCourse(dir, courses) ?? "general";
    await take(id, x, courseId); if (seen[id]) mine[id] = { path: x.path, courseId, at: now };
  }
  if (r.up || Object.keys(mine).length) r.news = true;
  if (Object.keys(mine).length) await writeIndex(p, index, mine, list?.etag);
  await setKV(seenKey(p), seen);
  const all = new Set([...Object.values({ ...index, ...mine })].map((e) => e.path.normalize("NFC").toLowerCase()));
  for (const [k, x] of there) if (all.has(k)) { r.count++; r.bytes += x.size; }
  await setKV(STATE, r); return r;
}
async function writeIndex(p: CloudProvider, index: Index, mine: Index, etag?: string) {
  for (let i = 0; ; i++) {
    try { return await p.write(PDFS_INDEX, join(index, mine), etag); } catch (e) {
      if (!(e instanceof CloudConflict) || i >= 2) throw e;
      const again = await p.read<Index>(PDFS_INDEX); index = join(index, clean(again?.data)); etag = again?.etag;
    }
  }
}
