/** The PDF studio: one file on the whole screen (or in its pane), with the tools around it. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MakeCard } from "../components/cards/MakeCard";
import { toast } from "../components/fx";
import type { MenuItem } from "../components/OverflowMenu";
import { Alert } from "../components/ui";
import { renameFile } from "../notes/books";
import { fixVisualHebrew, looksVisualHebrew } from "../study/search";
import { useNarrow } from "../workspace/pane";
import { ClashDialog, CropDialog, InsertDialog, MathDialog, StudioSettings, StyleDialog } from "./dialogs";
import { EasyPad } from "./EasyPad";
import { heightOf, onDark, PIN } from "./engine/draw";
import { A4, blankPage, cloneObjs, copyPage, insertPage, movePage, newId, removePage, rotatePage, round, setLook, setObjs, toggleMark, topAt, transform, unionBox, wipe, type Doc, type Formula, type Ink, type Look, type Obj, type Page, type Pic, type Sticky, type TextBox } from "./engine/model";
import type { Region } from "./engine/ruler";
import { find, type Found } from "./find";
import { Ic } from "./icons";
import { FavPens } from "./Pens";
import { prefs, setPrefs, usePrefs, type Prefs, type Tool } from "./prefs";
import { jpegOf, nightPage, pagePicture, toJpeg } from "./render";
import { SelectionBox } from "./SelectionBox";
import type { Session } from "./session";
import { giveBack, printPdf, SavePill } from "./save";
import { SidePanel } from "./SidePanel";
import { Stage, type Fit, type Sel, type StageApi } from "./Stage";
import { TextEditor } from "./TextEditor";
import { KEYS, Toolbar, type Pop } from "./Toolbar";
import { ViewMenu } from "./ViewMenu";
import "./studio.css";

/** Copied marks, for another page or another file. */
let clip: { objs: Obj[]; from: Session } | null = null;
const CLIP = "havruta-marks";
const typing = (e: Event) => !!(e.target as Element | null)?.closest?.("input:not([type=checkbox]):not([type=radio]):not([type=color]),textarea,select,[contenteditable=true]");
const lookOfPage = (g: Page): Look => ({ tpl: g.tpl ?? "blank", fine: g.fine, tint: g.tint });
type Edit = { page: string; o: TextBox | Sticky; fresh: boolean };

export default function Studio({ s, courseId, inUse, onBack, onOpen, menu = [], chip, onChip, lead }: { s: Session; courseId: string; /** Keys go to this pane. */ inUse: boolean; onBack: () => void; /** Another file took over (a copy was made). */ onOpen: (id: string) => void; menu?: MenuItem[]; /** The folder or the notebook it is in. */ chip?: string; onChip?: () => void; /** A button before the name. */ lead?: ReactNode }) {
  const { t, i18n } = useTranslation(), view = useSyncExternalStore(s.subscribe, s.get), p = usePrefs(), phone = useNarrow(640), doc = view.history.doc;
  const [tool, setToolNow] = useState<Tool>("hand"), [editing, setEditing] = useState(!phone), [sel, setSel] = useState<Sel | null>(null), [edit, setEdit] = useState<Edit | null>(null);
  const [cur, setCur] = useState(0), [zoom, setZoom] = useState(1), [fit, setFit] = useState<Fit>("width"), [panel, setPanel] = useState(false), [full, setFull] = useState(false), [search, setSearch] = useState(false), [finds, setFinds] = useState<{ list: Found[]; at: number }>({ list: [], at: 0 });
  const [math, setMath] = useState<{ page: string; x: number; y: number; o?: Formula } | null>(null), [crop, setCrop] = useState<{ page: string; o: Pic } | null>(null), [insert, setInsert] = useState<number | null>(null), [settings, setSettings] = useState(false), [clash, setClash] = useState(false), [card, setCard] = useState<{ text: string; img?: string; page: number } | null>(null), [peek, setPeek] = useState<{ page: string; id: string } | null>(null), [pick, setPick] = useState<{ text: string; top: number; left: number } | null>(null);
  const [pop, setPop] = useState<Pop>(null), [ruler, setRuler] = useState(false), [easy, setEasy] = useState<{ page: string; r: Region } | null>(null), [paperOf, setPaperOf] = useState(false), rtl = i18n.dir() === "rtl", closePop = useCallback(() => setPop(null), []), noRuler = useCallback(() => setRuler(false), []);
  const [clipOn, setClipOn] = useState(!!clip), stage = useRef<StageApi>(null), file = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), reading = !editing;
  const now = useRef({ tool, sel, edit, doc, cur }); now.current = { tool, sel, edit, doc, cur };
  const pageOf = (id: string) => s.doc.pages.find((g) => g.id === id);

  const setTool = useCallback((x: Tool) => { if (x === "img") { file.current?.click(); return; } if (x === "math") { const m = stage.current!.middle(); setMath(m); return; } setToolNow(x); setPick(null); setPeek(null); if (!["hand", "lasso", "text", "note"].includes(x)) setSel(null); }, []);
  const onPage = useCallback((i: number) => setCur(i), []), onZoom = useCallback((z: number, f: Fit) => { setZoom(z); setFit(f); }, []);
  const change = (page: string, fn: (l: Obj[]) => Obj[]) => s.edit(setObjs(s.doc, page, fn));
  const put = (page: string, list: Obj[]) => { change(page, (l) => [...l, ...list]); setSel({ page, ids: list.map((o) => o.id) }); if (!["hand", "lasso"].includes(now.current.tool)) setToolNow("lasso"); };

  /* ---------- text and notes ---------- */
  const textStyle = () => { const q = prefs(); return { fs: q.fs, c: q.textC, bold: q.bold || undefined, italic: q.italic || undefined, bg: q.bg ? "#fef9c3" : undefined, border: q.border || undefined }; };
  const onTap = (page: string, x: number, y: number) => {
    const g = pageOf(page)!, hit = topAt(g.objs, x, y, 3); setPeek(null);
    if (now.current.edit) return; // the tap closed a text box
    if (hit?.k === "note" && !hit.open && (tool === "hand" || tool === "note")) { if (reading) setPeek({ page, id: hit.id }); else setEdit({ page, o: hit, fresh: false }); return; }
    if (tool === "text") {
      if (hit?.k === "text") return editObj(page, hit);
      const w = round(Math.min(g.w - 16, Math.max(120, prefs().fs * 16))), rtl = document.documentElement.dir === "rtl", st = textStyle();
      setSel(null); setEdit({ page, fresh: true, o: { id: newId(), k: "text", x: round(Math.min(g.w - w - 4, Math.max(4, rtl ? x - w : x))), y: round(y - st.fs * 0.85), w, h: st.fs * 2, rot: 0, text: "", ...st } });
    } else if (tool === "note") setEdit({ page, fresh: true, o: { id: newId(), k: "note", x: round(Math.min(g.w - 170, Math.max(2, x - PIN / 2))), y: round(Math.min(g.h - 60, Math.max(2, y - PIN / 2))), w: 160, h: 70, rot: 0, text: "", c: prefs().noteC } });
    else if (tool === "hand" && !reading) setSel(hit && hit.k !== "ink" && !(hit.k === "shape" && hit.white) ? { page, ids: [hit.id] } : null);
  };
  const editObj = (page: string, o: Obj) => {
    if (o.k === "math") setMath({ page, x: o.x + o.w / 2, y: o.y + o.h / 2, o });
    else if (o.k === "text" || o.k === "note") { if (o.k === "text") setPrefs({ fs: o.fs, textC: o.c, bold: !!o.bold, italic: !!o.italic, bg: !!o.bg, border: !!o.border }); setSel(null); setEdit({ page, o, fresh: false }); }
  };
  const onEdited = (e: Edit) => (o: TextBox | Sticky | null) => {
    setEdit((q) => (q === e || q?.o.id === e.o.id ? null : q));
    if (e.fresh) { if (o) { change(e.page, (l) => [...l, clean(o)]); if (o.k === "text") { setSel({ page: e.page, ids: [o.id] }); setToolNow((x) => (x === "text" ? "hand" : x)); } } }
    else if (!o || JSON.stringify(clean(o)) !== JSON.stringify(clean(e.o))) change(e.page, (l) => (o ? l.map((x) => (x.id === o.id ? clean(o) : x)) : l.filter((x) => x.id !== e.o.id)));
  };
  /** A text setting was changed: the open or chosen text box takes it. */
  const onStyle = () => {
    const st = textStyle();
    if (now.current.edit?.o.k === "text") setEdit((e) => e && { ...e, o: { ...e.o, ...st } as TextBox });
    else if (tool === "text" || tool === "hand") { const q = now.current.sel; if (q) change(q.page, (l) => (l.some((o) => o.k === "text" && q.ids.includes(o.id)) ? l.map((o) => { if (o.k !== "text" || !q.ids.includes(o.id)) return o; const n = clean({ ...o, ...st }) as TextBox; return { ...n, h: heightOf(n) }; }) : l)); }
  };

  /* ---------- pictures, formulas, copies ---------- */
  const addImage = async (f: Blob, at?: { page: string; x: number; y: number }) => {
    try {
      const { bytes, w, h } = await toJpeg(f), m = at ?? stage.current!.middle(), g = pageOf(m.page)!, k = Math.min((g.w * 0.6) / w, (g.h * 0.6) / h, 0.75), a = await s.addAsset(bytes), W = round(w * k), H = round(h * k);
      put(m.page, [{ id: newId(), k: "img", a, x: round(Math.min(g.w - W, Math.max(0, m.x - W / 2))), y: round(Math.min(g.h - H, Math.max(0, m.y - H / 2))), w: W, h: H, rot: 0 }]);
    } catch { toast(t("pdfst.badImage"), 5000); }
  };
  const addMath = (tex: string, c: string, size: { w: number; h: number }) => {
    const m = math!; setMath(null);
    if (m.o) { const o = m.o, k = (o.h / Math.max(0.01, prevH.current ?? size.h)), w = round(size.w * k), h = round(size.h * k); change(m.page, (l) => l.map((x) => (x.id === o.id ? { ...o, tex, c, x: round(m.x - w / 2), y: round(m.y - h / 2), w, h } : x))); return; }
    const g = pageOf(m.page)!, k = Math.min(18, (g.w * 0.8) / size.w), w = round(size.w * k), h = round(size.h * k);
    put(m.page, [{ id: newId(), k: "math", tex, c, x: round(m.x - w / 2), y: round(m.y - h / 2), w, h, rot: 0 }]);
  };
  const prevH = useRef<number | null>(null);
  useEffect(() => { prevH.current = null; if (math?.o) void import("./engine/mathCanvas").then((q) => q.makeMath(math.o!.tex, math.o!.c)).then((q) => { prevH.current = q?.h ?? null; }); }, [math]);
  const chosen = () => { const q = now.current.sel; return q ? pageOf(q.page)?.objs.filter((o) => q.ids.includes(o.id)) ?? [] : []; };
  const copy = () => { const l = chosen(); if (l.length) { clip = { objs: l, from: s }; setClipOn(true); toast(t("pdfst.copied", { count: l.length })); void navigator.clipboard?.writeText(CLIP).catch(() => {}); } };
  const paste = async () => {
    if (!clip) return; const m = stage.current!.middle(), names = new Map<string, string>();
    if (clip.from !== s) for (const o of clip.objs) if (o.k === "img" && clip.from.assets[o.a] && !names.has(o.a)) names.set(o.a, await s.addAsset(clip.from.assets[o.a]));
    const u = unionBox(clip.objs)!, dx = round(m.x - (u[0] + u[2]) / 2), dy = round(m.y - (u[1] + u[3]) / 2);
    put(m.page, clip.objs.map((o) => { const n = { ...transform(o, { dx, dy }), id: newId() }; return n.k === "img" ? { ...n, a: names.get(n.a) ?? n.a } : n; }));
  };
  const duplicate = () => { const q = now.current.sel, l = chosen(); if (q && l.length) put(q.page, cloneObjs(l)); };
  const erase = () => { const q = now.current.sel; if (q) { change(q.page, (l) => l.filter((o) => !q.ids.includes(o.id))); setSel(null); } };
  const order = (front: boolean) => { const q = now.current.sel; if (q) change(q.page, (l) => { const a = l.filter((o) => q.ids.includes(o.id)), b = l.filter((o) => !q.ids.includes(o.id)); return front ? [...b, ...a] : [...a, ...b]; }); };
  const cut = () => { copy(); erase(); };
  const wipePage = () => { const g = s.doc.pages[now.current.cur]; if (!g) return; const next = wipe(g.objs, prefs().hlOnly); if (next === g.objs) { toast(t("pdfst.wipeNone")); return; } setSel(null); s.edit(setObjs(s.doc, g.id, () => next)); toast(t("pdfst.wiped"), 7000, { label: t("pdfst.undoIt"), run: () => s.undo() }); };
  const setText = (x: Partial<Prefs>) => { setPrefs(x); onStyle(); };
  const cite = (i: number) => `[${view.name.replace(/\.pdf$/i, "")} · ${t("pdfst.pageShort", { n: i + 1 })}]`;
  const onSnip = async (page: string, [x, y, w, h]: [number, number, number, number]) => {
    const g = pageOf(page)!, i = s.doc.pages.indexOf(g), k = Math.min(3, 900 / Math.max(w, h)), whole = await pagePicture(s, g, k); if (!whole) return;
    const cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k); cv.getContext("2d")!.drawImage(whole, -Math.round(x * k), -Math.round(y * k)); whole.width = 0;
    const b = await jpegOf(cv, 0.82), r = new FileReader(); r.onload = () => setCard({ text: "", img: r.result as string, page: i }); r.readAsDataURL(b);
  };

  /* ---------- pages ---------- */
  const go = (i: number) => stage.current?.go(i);
  const ops = {
    insert: (i: number) => setInsert(i), move: (id: string, to: number) => { s.edit(movePage(s.doc, id, to)); }, rotate: (id: string) => s.edit(rotatePage(s.doc, id)), copy: (id: string) => s.edit(copyPage(s.doc, id)),
    remove: (id: string) => { setSel(null); s.edit(removePage(s.doc, id)); toast(t("pdfst.pageDeleted"), 6000, { label: t("pdfst.undoIt"), run: () => s.undo() }); }, mark: (id: string) => s.edit(toggleMark(s.doc, id)),
  };
  const near = insert === null ? undefined : doc.pages[Math.max(0, insert - 1)], a4ish = (g: Page) => Math.abs(g.w - A4[0]) < 6 && Math.abs(g.h - A4[1]) < 6;

  /* ---------- the enlarged writing area ---------- */
  /** On this page, at the side the writing starts from. */
  const regionOn = (g: Page, y = 24): Region => { const w = round(g.w / 2.8); return { x: prefs().padRtl ? round(g.w - w - 16) : 16, y: round(Math.min(g.h - 60, Math.max(0, y))), w, h: 50 }; };
  const toggleEasy = () => { if (easy) return setEasy(null); const m = stage.current!.middle(), g = pageOf(m.page)!; setEasy({ page: g.id, r: regionOn(g, m.y - 60) }); if (!["pen", "hl", "eraser"].includes(tool)) setTool("pen"); };
  const onRegion = useCallback((r: Region) => setEasy((e) => e && { ...e, r }), []), easyPage = easy && doc.pages.find((g) => g.id === easy.page), easyBase = useCallback(() => (easy ? stage.current?.base(easy.page) ?? null : null), [easy?.page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const g = doc.pages[cur]; if (easy && g && (easy.page !== g.id || !easyPage)) setEasy({ page: g.id, r: regionOn(g) }); }, [cur, doc.pages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (reading) setEasy(null); }, [reading]);
  // What is being written stays in sight above the strip.
  useEffect(() => { if (!easy) return; const a = root.current?.querySelector(".ps-region")?.getBoundingClientRect(), b = root.current?.querySelector(".ps-stage")?.getBoundingClientRect(); if (a && b && (a.top < b.top + 4 || a.bottom > b.bottom - 4)) stage.current?.go(doc.pages.findIndex((g) => g.id === easy.page), easy.r.y); }, [easy?.r.y, easy?.page, !!easy]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ x: number; y: number; r: Region; k: number } | null>(null);
  const region = (g: Page, px: number) => <div data-ui className="ps-region" data-testid="ps-region" style={{ left: easy!.r.x * px, top: easy!.r.y * px, width: easy!.r.w * px, height: easy!.r.h * px }}
    onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, r: easy!.r, k: px }; }}
    onPointerMove={(e) => { const q = drag.current; if (q) onRegion({ ...q.r, x: round(Math.min(g.w - q.r.w, Math.max(0, q.r.x + (e.clientX - q.x) / q.k))), y: round(Math.min(g.h - q.r.h, Math.max(0, q.r.y + (e.clientY - q.y) / q.k))) }); }}
    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}><i /></div>;

  /* ---------- selected text of the file ---------- */
  useEffect(() => {
    let id = 0;
    const read = () => {
      const q = getSelection(), el = root.current; if (!q || q.isCollapsed || !el || !q.anchorNode || !el.contains(q.anchorNode) || !(q.anchorNode.parentElement?.closest(".pdfText"))) return setPick(null);
      const raw = q.toString().trim(); if (!raw) return setPick(null);
      const r = q.getRangeAt(0).getBoundingClientRect(), b = el.getBoundingClientRect(); setPick({ text: looksVisualHebrew(raw) ? fixVisualHebrew(raw) : raw, top: Math.min(b.height - 60, Math.max(60, r.bottom - b.top + 8)), left: Math.max(8, Math.min(b.width - 300, r.left - b.left)) });
    }, h = () => { clearTimeout(id); id = window.setTimeout(read, 200); };
    document.addEventListener("selectionchange", h); return () => { clearTimeout(id); document.removeEventListener("selectionchange", h); };
  }, []);
  /** The words that are selected get a marker line each. */
  const markText = () => {
    const q = getSelection(); if (!q?.rangeCount) return; let d: Doc = s.doc; const rects = [...q.getRangeAt(0).getClientRects()];
    for (const el of root.current!.querySelectorAll<HTMLElement>("[data-page]")) {
      const b = el.getBoundingClientRect(), g = pageOf(el.dataset.page!)!, k = b.width / g.w, rows: [number, number, number, number][] = [];
      for (const r of rects) { if (r.width < 2 || r.height > b.height / 3 || r.top < b.top - 2 || r.bottom > b.bottom + 2) continue; const v: [number, number, number, number] = [(r.left - b.left) / k, (r.top - b.top) / k, (r.right - b.left) / k, (r.bottom - b.top) / k], row = rows.find((o) => Math.abs((o[1] + o[3]) / 2 - (v[1] + v[3]) / 2) < (v[3] - v[1]) * 0.5 && v[0] < o[2] + 14 && v[2] > o[0] - 14); if (row) { row[0] = Math.min(row[0], v[0]); row[1] = Math.min(row[1], v[1]); row[2] = Math.max(row[2], v[2]); row[3] = Math.max(row[3], v[3]); } else rows.push(v); }
      if (rows.length) d = setObjs(d, g.id, (l) => [...l, ...rows.map(([x0, y0, x1, y1]): Ink => { const w = round((y1 - y0) * 0.95), y = round((y0 + y1) / 2); return { id: newId(), k: "ink", pen: "hl", c: prefs().hlC, w, pts: [round(Math.min(x1, x0 + w / 2)), y, 0.5, round(Math.max(x0, x1 - w / 2)), y, 0.5] }; })]);
    }
    s.edit(d); q.removeAllRanges(); setPick(null);
  };

  /* ---------- keys ---------- */
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!inUse || document.querySelector("[aria-modal=true]")) return; const mod = e.ctrlKey || e.metaKey, k = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
    const run = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
    if (mod && k === "s") return run(() => void s.flush());
    if (mod && k === "f" && !e.shiftKey) return run(() => setSearch(true));
    if (typing(e)) return;
    if (e.key === "Escape") { if (pop) run(closePop); else if (sel || peek) run(() => { setSel(null); setPeek(null); }); else if (search) run(() => setSearch(false)); else if (full) run(() => setFull(false)); return; }
    if (mod && (k === "z" || k === "y") && !reading) return run(() => (k === "y" || e.shiftKey ? s.redo() : s.undo()));
    if (mod && (k === "=" || k === "+")) return run(() => stage.current?.zoom(zoom * 1.2)); if (mod && k === "-") return run(() => stage.current?.zoom(zoom / 1.2)); if (mod && k === "0") return run(() => stage.current?.fit("width"));
    if (mod && k === "d" && sel) return run(duplicate);
    if (mod || e.altKey || reading) return;
    if (sel && (e.key === "Delete" || e.key === "Backspace")) return run(erase);
    if (sel && e.key.startsWith("Arrow")) return run(() => { const d = e.shiftKey ? 10 : 1, dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0; change(sel.page, (l) => l.map((o) => (sel.ids.includes(o.id) ? transform(o, { dx, dy }) : o))); });
    if (k === "r" && !e.shiftKey && !e.repeat) return run(() => setRuler(!ruler));
    const hit = Object.entries(KEYS).find(([, v]) => v!.toLowerCase() === k); if (hit && !e.shiftKey && !e.repeat) run(() => { setPop(null); setTool(hit[0] as Tool); });
  };
  const clipboard = useRef<(e: ClipboardEvent) => void>(() => {});
  clipboard.current = (e) => {
    if (!inUse || reading || typing(e) || document.querySelector("[aria-modal=true]")) return;
    if (e.type === "copy") { if (now.current.sel && getSelection()?.isCollapsed !== false) { e.preventDefault(); e.clipboardData?.setData("text/plain", CLIP); const l = chosen(); clip = { objs: l, from: s }; setClipOn(true); toast(t("pdfst.copied", { count: l.length })); } return; }
    const img = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
    if (img) { e.preventDefault(); void addImage(img); } else if (clip && e.clipboardData?.getData("text/plain") === CLIP) { e.preventDefault(); void paste(); }
    else { const text = e.clipboardData?.getData("text/plain").trim(); if (text && text !== CLIP) { e.preventDefault(); const m = stage.current!.middle(), g = pageOf(m.page)!, w = Math.min(g.w - 20, 320), o = clean({ id: newId(), k: "text", x: round(Math.max(4, m.x - w / 2)), y: m.y, w, h: 20, rot: 0, text: text.slice(0, 5000), ...textStyle() } as TextBox) as TextBox; put(m.page, [{ ...o, h: heightOf(o) }]); } }
  };
  useEffect(() => { const k = (e: KeyboardEvent) => keys.current(e), c = (e: ClipboardEvent) => clipboard.current(e); addEventListener("keydown", k, true); addEventListener("paste", c); addEventListener("copy", c); return () => { removeEventListener("keydown", k, true); removeEventListener("paste", c); removeEventListener("copy", c); }; }, []);

  /* ---------- the whole screen ---------- */
  useEffect(() => { const f = () => { if (!document.fullscreenElement) setFull(false); }; document.addEventListener("fullscreenchange", f); return () => { document.removeEventListener("fullscreenchange", f); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }; }, []);
  const toggleFull = () => { const on = !full; setFull(on); if (on) void document.documentElement.requestFullscreen?.().catch(() => { /* an iPhone: the app's own bars go, the browser's stay */ }); else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  useEffect(() => { document.documentElement.toggleAttribute("data-ps-full", full); return () => document.documentElement.removeAttribute("data-ps-full"); }, [full]);
  useEffect(() => { if (view.save === "clash") setClash(true); }, [view.save]);
  const asked = useRef(false);
  useEffect(() => { if (view.save === "ask" && !asked.current) { asked.current = true; toast(t("pdfst.askDisk"), 12_000, { label: t("pdfst.allow"), run: () => void s.allow() }); } }, [view.save, s, t]);
  useEffect(() => { if (reading) { setToolNow("hand"); setSel(null); setPop(null); } }, [reading]);
  useEffect(() => { if (view.pictures) toast(t("pdfst.asPictures"), 8000); }, [view.pictures, t]);
  useEffect(() => { if (sel && !pageOf(sel.page)?.objs.some((o) => sel.ids.includes(o.id))) setSel(null); }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps

  const over = useMemo(() => new Map<string, Found[]>(), [finds.list]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!over.size) for (const f of finds.list) over.set(f.page, [...(over.get(f.page) ?? []), f]);
  const layer = (id: string, px: number): ReactNode => {
    const g = doc.pages.find((x) => x.id === id)!, note = peek?.page === id ? g.objs.find((o) => o.id === peek.id) : undefined;
    return <>
      {over.get(id)?.flatMap((f) => f.rects.map((r, i) => <i key={`${finds.list.indexOf(f)}-${i}`} className="ps-find" data-on={finds.list[finds.at] === f || undefined} style={{ left: r[0] * px, top: r[1] * px, width: (r[2] - r[0]) * px, height: (r[3] - r[1]) * px }} />))}
      {g.mark && <span className="ps-ribbon" aria-hidden><Ic n="bookmark" className="ps-filled" /></span>}
      {sel?.page === id && !edit && <SelectionBox page={g} ids={sel.ids} px={px} stage={() => stage.current} onChange={(next) => { const m = new Map(next.map((o) => [o.id, o])); change(id, (l) => l.map((o) => m.get(o.id) ?? o)); }} onDuplicate={duplicate} onCopy={copy} onDelete={erase} onOrder={order} onEdit={(o) => editObj(id, o)} onCrop={(o) => setCrop({ page: id, o: o as Pic })} onCut={cut} onCard={(b) => void onSnip(id, b)} />}
      {edit?.page === id && <TextEditor key={edit.o.id} o={edit.o} px={px} pw={g.w * px} fresh={edit.fresh} set={setText} dark={edit.o.k === "text" && nightPage(g) ? onDark(edit.o).c : undefined} onDone={onEdited(edit)} />}
      {easy?.page === id && region(g, px)}
      {note?.k === "note" && <div data-ui className="ps-edit ps-edit-note ps-peek" dir="auto" style={{ left: Math.max(0, Math.min(note.x * px, g.w * px - 224)), top: note.y * px, background: note.c }}><p>{note.text}</p><button type="button" className="ps-mini" aria-label={t("common.close")} onClick={() => setPeek(null)}><Ic n="x" /></button></div>}
    </>;
  };

  if (view.error || !view.ready) return (
    <div className="ps" ref={root} data-testid="pdf-studio"><Head name={view.name} onBack={onBack} />
      {view.error ? <div className="mx-auto w-full max-w-lg p-4"><Alert tone="error">{t(`pdfst.err.${view.error}`)}</Alert>{menu.map((m) => <button key={m.label} type="button" className="act mt-3" onClick={m.run}><Ic n={m.icon} /> {m.label}</button>)}</div> : <div className="ps-wait" aria-busy="true"><span className="sr-only">{t("pdfst.opening")}</span></div>}</div>);

  const pct = Math.round(zoom * 100), here = doc.pages[cur], ours = here?.src === null;
  const rename = view.rec ? (x: string) => void renameFile({ id: s.id, name: view.name }, x) : undefined;
  return (
    <div className="ps" ref={root} data-full={full || undefined} data-phone={phone || undefined} data-reading={reading || undefined} data-testid="pdf-studio">
      <Head name={view.name} onBack={onBack} onName={rename} chip={phone ? undefined : chip} onChip={onChip} lead={lead} pill={<SavePill s={s} view={view} onClash={() => setClash(true)} />}>
        {(!phone || editing) && <button type="button" className="ps-h" aria-pressed={reading} onClick={() => setEditing(reading)} aria-label={t("pdfst.read")} title={t("pdfst.read")}><Ic n="read" /></button>}
        <button type="button" className="ps-h" aria-pressed={panel} onClick={() => setPanel(!panel)} aria-label={t("pdfst.panel")} title={t("pdfst.panel")}><Ic n="grid" /></button>
        <button type="button" className="ps-h" aria-pressed={search} onClick={() => setSearch(!search)} aria-label={t("pdfst.search")} title={t("pdfst.search")}><Ic n="search" /></button>
        <ViewMenu phone={phone} tiles={[
          { icon: "send", label: t("pdfst.shareShort"), run: () => void giveBack(s, t) }, { icon: "printer", label: t("pdfst.print"), run: () => void printPdf(s, t) },
          { icon: p.night ? "sun" : "moon", label: t("pdfst.night"), on: p.night, run: () => setPrefs({ night: !p.night }) }, { icon: full ? "shrink" : "expand", label: t("pdfst.full"), on: full, run: toggleFull }]} rows={[
          { icon: "fitWidth", label: t("pdfst.fitWidth"), on: fit === "width", run: () => stage.current?.fit("width") }, { icon: "fit", label: t("pdfst.fitPage"), on: fit === "page", run: () => stage.current?.fit("page") },
          { icon: "bookmark", label: t("pdfst.bookmark"), on: !!here?.mark, run: () => here && ops.mark(here.id) },
          ...(editing ? [{ icon: "sheet", label: t("pdfst.pageStyle"), run: () => setPaperOf(true) }, { icon: "addPage", label: t("pdfst.addAfter"), run: () => setInsert(cur + 1) }, { icon: "ball", label: t("pdfst.penOnly"), on: p.penOnly, run: () => setPrefs({ penOnly: !p.penOnly, penAsked: true }) }] : []),
          ...menu, { icon: "sliders", label: t("pdfst.settings"), run: () => setSettings(true) }]} />
      </Head>
      {search && <SearchBar s={s} finds={finds} onFinds={(list, at) => setFinds({ list, at })} onGo={(f) => stage.current?.go(f.i, f.rects[0][1])} onClose={() => { setSearch(false); setFinds({ list: [], at: 0 }); }} />}
      <div className="ps-main" data-dock={reading ? undefined : phone ? "phone" : p.dock} data-panel={panel || undefined}>
        {!reading && <Toolbar tool={tool} onTool={setTool} pop={pop} setPop={setPop} canUndo={view.history.undo.length > 0} canRedo={view.history.redo.length > 0} onUndo={() => s.undo()} onRedo={() => s.redo()} phone={phone} dock={p.dock} canPaste={clipOn} onPaste={() => void paste()} onStyle={onStyle} onWipe={wipePage} ruler={ruler} onRuler={() => setRuler(!ruler)} easy={!!easy} onEasy={toggleEasy} />}
        <div className="ps-body">
          {panel && <SidePanel s={s} view={view} cur={cur} onGo={(i) => { go(i); if (phone) setPanel(false); }} ops={ops} onClose={() => setPanel(false)} reading={reading} night={p.night} />}
          <Stage s={s} view={view} tool={reading ? "hand" : tool} sel={sel} setSel={setSel} hide={edit?.fresh ? undefined : edit?.o.id} reading={reading} night={p.night} flow={phone && p.flow === "2" ? "v" : p.flow} rtl={rtl} ruler={ruler} onRuler={noRuler} onTouch={closePop} api={stage} onPage={onPage} onZoom={onZoom} onTap={onTap} onSnip={(g, r) => void onSnip(g, r)} onEdit={editObj}
            over={<>
              {!phone && !reading && <FavPens tool={tool} onTool={setTool} />}
              <div className="ps-corner">
                {p.lock && !reading && <button type="button" className="ps-locked" data-testid="ps-locked" onClick={() => setPrefs({ lock: false })} aria-label={t("pdfst.unlock")} title={t("pdfst.unlock")}><Ic n="lock" /></button>}
                <div className="ps-view"><span className="ps-count" aria-live="polite">{t("pdfst.pageOf", { n: cur + 1, of: doc.pages.length })}</span>
                  {!phone && <><button type="button" disabled={p.lock} onClick={() => stage.current?.zoom(zoom / 1.2)} aria-label={t("pdfst.zoomOut")}><Ic n="minus" /></button><button type="button" className="ps-pct" disabled={p.lock} onClick={() => stage.current?.zoom(1)} title={t("pdfst.realSize")} dir="ltr">{pct}%</button><button type="button" disabled={p.lock} onClick={() => stage.current?.zoom(zoom * 1.2)} aria-label={t("pdfst.zoomIn")}><Ic n="plus" /></button></>}</div>
              </div></>}>{layer}</Stage>
          {reading && <button type="button" className="ps-fab" onClick={() => { setEditing(true); setToolNow("pen"); }}><Ic n="pencil" /> {t("pdfst.editMode")}</button>}
        </div>
        {easy && easyPage && <EasyPad s={s} page={easyPage} tool={tool} region={easy.r} onRegion={onRegion} base={easyBase} onClose={() => setEasy(null)} tick={view.tick} />}
      </div>
      {pick && <div role="toolbar" aria-label={t("pdfst.selection")} className="ps-pick" style={{ top: pick.top, left: pick.left }} onPointerDown={(e) => e.preventDefault()}>
        {!reading && <button type="button" onClick={markText}><Ic n="mark" /> {t("pdfst.highlight")}</button>}
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(pick.text).then(() => toast(t("pdfst.textCopied"))); setPick(null); }}><Ic n="copy" /> {t("pdfst.copy")}</button>
        <button type="button" onClick={() => { setCard({ text: pick.text, page: cur }); setPick(null); }}><Ic n="layers" /> {t("pdfst.toCard")}</button></div>}
      <input ref={file} type="file" accept="image/*" hidden data-testid="ps-image" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addImage(f); }} />
      {math && <MathDialog tex={math.o?.tex ?? ""} c={math.o?.c ?? prefs().textC} onDone={addMath} onClose={() => setMath(null)} />}
      {crop && <CropDialog s={s} o={crop.o} onClose={() => setCrop(null)} onDone={(o) => { const q = crop; setCrop(null); change(q.page, (l) => l.map((x) => (x.id === o.id ? clean({ ...o, x: round(o.x), y: round(o.y), w: round(o.w), h: round(o.h) }) : x))); }} />}
      {insert !== null && near && <InsertDialog init={near.src === null ? lookOfPage(near) : { tpl: "lined" }} n={insert + 1} like={!a4ish(near)} onClose={() => setInsert(null)} onDone={(k, a4) => { const [w, h] = a4 ? A4 : [near.w, near.h]; s.edit(insertPage(s.doc, insert, blankPage(w, h, k.tpl, k))); setInsert(null); const at = insert; requestAnimationFrame(() => go(at)); }} />}
      {paperOf && here && <StyleDialog init={ours ? lookOfPage(here) : null} many={doc.pages.filter((g) => g.src === null).length > 1} onClose={() => setPaperOf(false)} onDone={(l, all) => { setPaperOf(false); s.edit(setLook(s.doc, all ? s.doc.pages.map((g) => g.id) : [here.id], l)); }} />}
      {settings && <StudioSettings phone={phone} onClose={() => setSettings(false)} />}
      {clash && view.save === "clash" && <ClashDialog name={view.name} disk={s.onDisk} onClose={() => setClash(false)} onPick={(k) => { setClash(false); setSel(null); void s.settle(k).then((id) => { if (k === "copy") { toast(t("pdfst.clash.copied"), 6000); onOpen(id); } }).catch(() => toast(t("pdfst.saveFailed"), 6000)); }} />}
      {card && <MakeCard courseId={courseId} text={card.text} img={card.img} source={cite(card.page)} onClose={() => { setCard(null); if (tool === "snip") setToolNow("hand"); }} />}
    </div>
  );
}
/** Settings that are off are left out, so they are not written in the file. */
const clean = <T extends Obj>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function Head({ name, onBack, onName, chip, onChip, lead, pill, children }: { name: string; onBack: () => void; /** The name can be changed where it stands. */ onName?: (x: string) => void; chip?: string; onChip?: () => void; lead?: ReactNode; pill?: ReactNode; children?: ReactNode }) {
  const { t } = useTranslation(), bare = name.replace(/\.pdf$/i, ""), [v, setV] = useState<string | null>(null), over = useRef(false);
  const end = (keep: boolean) => { if (over.current) return; over.current = true; const x = v?.trim(); setV(null); if (keep && x && x !== bare) onName!(x); };
  return <header className="ps-head"><button type="button" className="ps-h" onClick={onBack} aria-label={t("pdfst.close")} title={t("pdfst.close")}><Ic n="prev" /></button>{lead}
    <div className="ps-title">{v !== null ? <input autoFocus className="ps-name" dir="auto" value={v} maxLength={120} aria-label={t("pdfst.rename")} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(true)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter") { e.preventDefault(); end(true); } if (e.key === "Escape") { e.stopPropagation(); end(false); } }} />
      : <h1 dir="auto" title={name}>{onName ? <button type="button" title={t("pdfst.rename")} onClick={() => { over.current = false; setV(bare); }}><bdi>{bare}</bdi></button> : bare}</h1>}
      {chip && (onChip ? <button type="button" className="ps-where" onClick={onChip}><Ic n="folder" /> <bdi>{chip}</bdi></button> : <span className="ps-where"><Ic n="folder" /> <bdi>{chip}</bdi></span>)}{pill}</div><div className="ps-acts">{children}</div></header>;
}

function SearchBar({ s, finds, onFinds, onGo, onClose }: { s: Session; finds: { list: Found[]; at: number }; onFinds: (l: Found[], at: number) => void; onGo: (f: Found) => void; onClose: () => void }) {
  const { t } = useTranslation(), [q, setQ] = useState(""), [busy, setBusy] = useState(false), run = useRef(0), out = useRef({ onFinds, onGo }); out.current = { onFinds, onGo };
  useEffect(() => { const n = ++run.current; if (!q.trim()) { out.current.onFinds([], 0); setBusy(false); return; } setBusy(true); let went = false; const id = setTimeout(() => void find(s, q, (l, done) => { out.current.onFinds(l, 0); if (l.length && !went) { went = true; out.current.onGo(l[0]); } if (done) setBusy(false); }, () => run.current === n), 250); return () => { clearTimeout(id); run.current++; }; }, [q, s]);
  const step = (d: number) => { const n = finds.list.length; if (!n) return; const at = (finds.at + d + n) % n; onFinds(finds.list, at); onGo(finds.list[at]); };
  return (
    <div className="ps-search" role="search">
      <Ic n="search" /><input autoFocus type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("pdfst.searchIn")} aria-label={t("pdfst.searchIn")} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } if (e.key === "Escape") { e.stopPropagation(); onClose(); } }} />
      <span aria-live="polite" className="tabular-nums">{q.trim() && (finds.list.length ? `${finds.at + 1}/${finds.list.length}` : busy ? "…" : t("pdfst.noFinds"))}</span>
      <button type="button" className="ps-mini" disabled={!finds.list.length} onClick={() => step(-1)} aria-label={t("pdfst.prevFind")}><Ic n="front" /></button><button type="button" className="ps-mini" disabled={!finds.list.length} onClick={() => step(1)} aria-label={t("pdfst.nextFind")}><Ic n="back" /></button>
      <button type="button" className="ps-mini" onClick={onClose} aria-label={t("common.close")}><Ic n="x" /></button>
    </div>
  );
}
