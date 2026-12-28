/**
 * Writing the marks into a real PDF, and getting them back from it.
 *
 * What goes in: for each page one drawing of ours (a Form XObject marked /HavrutaLayer), so every reader shows it; and a
 * small compressed stream named `havruta-annotations-v1` with the marks themselves, which other readers skip. Opening the
 * file here again takes our drawing off and gives the marks back, so nothing is ever drawn twice and the page under them
 * is exactly as it came. Pictures are kept once, inside the drawing. No DOM here: it also runs in a worker (bake.worker.ts).
 */
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRawStream, PDFRef, PDFStream, type PDFObject } from "pdf-lib";
import { placeOn } from "../../study/pdfPlace";
import type { Paint, Seg } from "./ink";
import { inkPaint } from "./ink";
import { onDark } from "./draw";
import { cleanDoc, isDark, type Assets, type Doc, type Obj, type Page } from "./model";
import { paper, shapePaint } from "./shapes";

export const STATE = "havruta-annotations-v1";
const N = (s: string) => PDFName.of(s), LAYER = N("HavrutaLayer"), IMG = N("HavrutaImg"), CONTENTS = N("Contents"), ROTATE = N("Rotate"), KIDS = N("Kids");
/** Marks that are drawn as pictures (text, formulas, notes), ready as PNG, by mark id. */
export type Rasters = Record<string, Uint8Array>;

const n = (v: number) => String(Math.round(v * 1000) / 1000);
const rgb = (hex: string) => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");
const ops = (d: Seg[]) => d.map((s) => (s[0] === "Z" ? "h" : `${(s.slice(1) as number[]).map(n).join(" ")} ${s[0] === "M" ? "m" : s[0] === "L" ? "l" : "c"}`)).join("\n");

/** pdf-lib's text for one page: paints in order, with the states they need. */
class Layer {
  out: string[] = []; states = new Map<string, string>(); images = new Map<string, PDFRef>();
  paint(p: Paint) {
    const a = p.alpha ?? 1; this.out.push("q");
    if (a !== 1 || p.multiply) { const key = `${a}|${p.multiply ? 1 : 0}`; if (!this.states.has(key)) this.states.set(key, `S${this.states.size}`); this.out.push(`/${this.states.get(key)} gs`); }
    if (p.fill) this.out.push(`${rgb(p.fill)} rg`, ops(p.d), "f");
    if (p.stroke) this.out.push(`${rgb(p.stroke)} RG ${n(p.lw ?? 1)} w ${p.butt || (p.dash && p.dash[0] > 0.1) ? 0 : 1} J 1 j [${(p.dash ?? []).map(n).join(" ")}] 0 d`, ops(p.d), "S");
    this.out.push("Q");
  }
  /** A picture in its box; `crop` shows only a part of it. */
  image(ref: PDFRef, o: { x: number; y: number; w: number; h: number; rot: number }, crop?: [number, number, number, number]) {
    let name = [...this.images].find(([, r]) => r === ref)?.[0]; if (!name) this.images.set((name = `I${this.images.size}`), ref);
    const t = (o.rot * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), [u, v, uw, vh] = crop ?? [0, 0, 1, 1], W = o.w / uw, H = o.h / vh;
    this.out.push("q", `1 0 0 1 ${n(o.x + o.w / 2)} ${n(o.y + o.h / 2)} cm`, `${n(c)} ${n(s)} ${n(-s)} ${n(c)} 0 0 cm`, `${n(-o.w / 2)} ${n(-o.h / 2)} ${n(o.w)} ${n(o.h)} re W n`,
      // Pictures stand on their feet in a PDF, and here y goes down: turned over once more.
      `${n(W)} 0 0 ${n(-H)} ${n(-o.w / 2 - u * W)} ${n(-o.h / 2 - v * H + H)} cm`, `/${name} Do`, "Q");
  }
}

const arr = (x: PDFObject | undefined) => (x instanceof PDFArray ? x : undefined);
const isOurs = (pdf: PDFDocument, ref: PDFObject) => { const o = pdf.context.lookup(ref); return o instanceof PDFStream && o.dict.has(LAYER); };
/** What the page shows of itself, in its own upright units. */
function view(leaf: PDFPageLeaf) {
  const r = (a: PDFArray) => a.asRectangle(), m = r(leaf.MediaBox()), c = leaf.CropBox() ? r(leaf.CropBox()!) : m;
  const x = Math.max(m.x, c.x), y = Math.max(m.y, c.y), w = Math.min(m.x + m.width, c.x + c.width) - x, h = Math.min(m.y + m.height, c.y + c.height) - y;
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : m;
}

/** The pictures only our drawing used go with it, so a file does not grow with every save. */
function forget(pdf: PDFDocument, form: PDFStream) {
  const xo = form.dict.lookupMaybe(N("Resources"), PDFDict)?.lookupMaybe(N("XObject"), PDFDict);
  for (const [, v] of xo?.entries() ?? []) if (v instanceof PDFRef) { const im = pdf.context.lookup(v), mask = im instanceof PDFStream ? im.dict.get(N("SMask")) : undefined; if (mask instanceof PDFRef) pdf.context.delete(mask); pdf.context.delete(v); }
}
/** Takes our drawings and data out of an opened file. Returns which pages really had one. */
function strip(pdf: PDFDocument): boolean[] {
  const state = pdf.catalog.get(N(STATE)); if (state instanceof PDFRef) pdf.context.delete(state);
  pdf.catalog.delete(N(STATE));
  return pdf.getPages().map(({ node }) => {
    const list = arr(node.Contents()); if (!list) return false;
    const keep = list.asArray().filter((r) => !isOurs(pdf, r)), had = keep.length < list.size();
    if (!had) return false;
    for (const r of list.asArray()) if (r instanceof PDFRef && isOurs(pdf, r)) pdf.context.delete(r);
    node.set(CONTENTS, pdf.context.obj(keep));
    const xo = node.Resources()?.lookupMaybe(N("XObject"), PDFDict);
    if (xo) for (const [k, v] of xo.entries()) { const s = pdf.context.lookup(v); if (s instanceof PDFStream && s.dict.has(LAYER)) { xo.delete(k); forget(pdf, s); if (v instanceof PDFRef) pdf.context.delete(v); } }
    return true;
  });
}
const has = (b: Uint8Array, s: string) => {
  const w = [...s].map((c) => c.charCodeAt(0)), end = b.length - w.length;
  for (let i = b.indexOf(w[0]); i >= 0 && i <= end; i = b.indexOf(w[0], i + 1)) { let k = 1; while (k < w.length && b[i + k] === w[k]) k++; if (k === w.length) return true; }
  return false;
};
const inflate = (s: PDFObject | undefined) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : null);

export interface Opened { base: Uint8Array; doc: Doc | null; assets: Assets }
/** A file as it came, or one of ours with its marks taken off the pages and given back as things that can be edited. */
export async function readPdf(bytes: Uint8Array): Promise<Opened> {
  const plain: Opened = { base: bytes, doc: null, assets: {} };
  if (!has(bytes, `/${STATE}`)) return plain;
  let pdf: PDFDocument;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); } catch { return plain; }
  let doc: Doc | null = null;
  try { const raw = inflate(pdf.catalog.lookup(N(STATE))); doc = raw && cleanDoc(JSON.parse(new TextDecoder().decode(raw))); } catch { /* not readable: the drawing stays as it is */ }
  // Another program added or removed pages, so the list no longer fits: what is drawn stays drawn.
  if (!doc || doc.pages.length !== pdf.getPageCount()) return plain;
  const assets: Assets = {};
  for (const [, o] of pdf.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && o.dict.has(IMG)) { const id = o.dict.lookup(IMG); if (id instanceof PDFHexString) assets[id.decodeText()] = o.contents.slice(); }
  const drawn = strip(pdf);
  // A page whose drawing another program melted into the page keeps it there, and its marks are not added a second time.
  doc = { ...doc, pages: doc.pages.map((p, i) => ({ ...p, src: p.src === null && drawn[i] ? null : i, ...(p.src === null && drawn[i] ? {} : { tpl: undefined, fine: undefined, tint: undefined }), rot: 0, objs: drawn[i] ? p.objs.filter((o) => o.k !== "img" || assets[o.a]) : [] })) };
  return { base: await pdf.save({ updateFieldAppearances: false }), doc, assets };
}

export interface BakeIn { base: Uint8Array | null; doc: Doc; assets: Assets; rasters: Rasters }
/** The clean file with the marks, page changes and new pages, as one new PDF. */
export async function bakePdf({ base, doc, assets, rasters }: BakeIn): Promise<Uint8Array> {
  const pdf = base ? await PDFDocument.load(base, { updateMetadata: false }) : await PDFDocument.create(), cx = pdf.context;
  if (base) strip(pdf);
  const had = pdf.getPages().map((p) => p.node), used = new Set<number>();
  for (const l of had) for (const k of ["Resources", "MediaBox", "CropBox", "Rotate"]) { const v = l.getInheritableAttribute(N(k)); if (v) l.set(N(k), v); } // no longer from a parent it may lose
  const turned = had.map((l) => l.Rotate()?.asNumber() ?? 0);
  const jpg = new Map<string, PDFRef>(), png = new Map<string, PDFRef>();
  for (const p of doc.pages) for (const o of p.objs) {
    if (o.k === "img" && assets[o.a] && !jpg.has(o.a)) { const im = await pdf.embedJpg(assets[o.a]); await im.embed(); (cx.lookup(im.ref) as PDFStream).dict.set(IMG, PDFHexString.fromText(o.a)); jpg.set(o.a, im.ref); }
    else if (rasters[o.id] && !png.has(o.id)) { const im = await pdf.embedPng(rasters[o.id]); await im.embed(); png.set(o.id, im.ref); }
  }
  const tree = PDFPageTree.withContext(cx), treeRef = cx.register(tree), kids: PDFRef[] = [];
  const refs = pdf.getPages().map((p) => p.ref);
  doc.pages.forEach((p, i) => {
    let leaf: PDFPageLeaf, ref: PDFRef;
    if (p.src === null || !had[p.src]) { leaf = PDFPageLeaf.withContextAndParent(cx, treeRef); leaf.set(N("MediaBox"), cx.obj([0, 0, p.w, p.h])); leaf.set(N("Resources"), cx.obj({})); ref = cx.register(leaf); }
    else {
      if (used.has(p.src)) { leaf = had[p.src].clone(cx); const c = arr(leaf.Contents()); if (c) leaf.set(CONTENTS, cx.obj(c.asArray())); leaf.delete(N("Annots")); ref = cx.register(leaf); } else { leaf = had[p.src]; ref = refs[p.src]; used.add(p.src); }
      leaf.set(ROTATE, PDFNumber.of(((turned[p.src] + p.rot) % 360 + 360) % 360));
    }
    leaf.setParent(treeRef); kids.push(ref);
    draw(pdf, leaf, p, i, jpg, png);
  });
  refs.forEach((r, i) => { if (!used.has(i)) cx.delete(r); }); // a page that was taken out really leaves the file
  tree.set(KIDS, cx.obj(kids)); tree.set(N("Count"), PDFNumber.of(kids.length)); pdf.catalog.set(N("Pages"), treeRef);
  const state = new TextEncoder().encode(JSON.stringify({ v: 1, pages: doc.pages.map((p) => ({ ...p, rot: 0 })) }));
  // The stream says its own name, so a file of ours is known without opening it.
  pdf.catalog.set(N(STATE), cx.register(cx.flateStream(state, { Type: STATE })));
  return pdf.save({ updateFieldAppearances: false, addDefaultPage: false });
}

function draw(pdf: PDFDocument, leaf: PDFPageLeaf, p: Page, i: number, jpg: Map<string, PDFRef>, png: Map<string, PDFRef>) {
  const l = new Layer(), cx = pdf.context;
  if (p.src === null) for (const x of paper({ tpl: p.tpl ?? "blank", fine: p.fine, tint: p.tint }, p.w, p.h)) l.paint(x);
  const night = p.src === null && isDark(p.tint);
  for (const o of p.objs) one(l, night ? onDark(o) : o, jpg, png);
  if (!l.out.length && p.src !== null) return;
  // Upright page, y down → the page's own space, whichever way it is turned.
  const at = placeOn(view(leaf), leaf.Rotate()?.asNumber() ?? 0), a = (at.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), kx = at.width / p.w, ky = at.height / p.h;
  const m = [c * kx, s * kx, s * ky, -c * ky, at.x - s * at.height, at.y + c * at.height];
  const gs = Object.fromEntries([...l.states].map(([key, name]) => { const [alpha, mul] = key.split("|"); return [name, cx.obj({ Type: "ExtGState", ca: Number(alpha), CA: Number(alpha), BM: mul === "1" ? "Multiply" : "Normal" })]; }));
  const form = cx.register(cx.flateStream(l.out.join("\n"), { Type: "XObject", Subtype: "Form", BBox: [0, 0, p.w, p.h], Resources: { ExtGState: gs, XObject: Object.fromEntries(l.images) }, HavrutaLayer: true }));
  const name = `HvL${i}`, wrap = (text: string) => cx.register(cx.stream(text, { HavrutaLayer: true }));
  const own = leaf.Resources(), res = own ? own.clone(cx) : (cx.obj({}) as PDFDict), xo = res.lookupMaybe(N("XObject"), PDFDict)?.clone(cx) ?? (cx.obj({}) as PDFDict);
  xo.set(N(name), form); res.set(N("XObject"), xo); leaf.set(N("Resources"), res); // copies: pages often share one list
  const raw = leaf.get(CONTENTS), now = arr(leaf.Contents())?.asArray() ?? (raw ? [raw] : []);
  leaf.set(CONTENTS, cx.obj([...(now.length ? [wrap("q\n"), ...now] : []), wrap(`${now.length ? "\nQ" : ""}\nq ${m.map(n).join(" ")} cm /${name} Do Q\n`)]));
}
function one(l: Layer, o: Obj, jpg: Map<string, PDFRef>, png: Map<string, PDFRef>) {
  if (o.k === "ink") return inkPaint(o).forEach((p) => l.paint(p));
  if (o.k === "shape") return shapePaint(o).forEach((p) => l.paint(p));
  const ref = o.k === "img" ? jpg.get(o.a) : png.get(o.id);
  if (ref) l.image(ref, o.k === "note" && !o.open ? { ...o, w: 18, h: 18 } : o, o.k === "img" ? o.crop : undefined);
}
