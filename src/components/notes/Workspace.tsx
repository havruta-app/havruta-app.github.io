/**
 * One notebook. With nothing open it lies on the table: folders as notebooks, notes and pages as sheets (BookGrid.tsx), or
 * all of it as a list. What is open takes the whole width, and the list can be called to its side. The address says it all:
 * `/<item>` what is open, `?in=<folder>` which folder we are in.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { addFiles } from "../../notes/addFiles";
import { newFolder, whereIs, type Thing } from "../../notes/books";
import { diskSoon } from "../../notes/disk";
import { ACCEPT } from "../../notes/myFiles";
import { recoverNotes } from "../../notes/rescue";
import { bookHref, cleanFolder, createNote, GENERAL, lastOf, noteHref, notesIn, placeIn, parentOf, resolveLink } from "../../notes/tree";
import { fileHref, openStudio } from "../../pdf-studio/open";
import { useNarrow } from "../../workspace/pane";
import { isSplit } from "../../workspace/workspaceStore";
import { toast } from "../fx";
import { WikiContext } from "../Markdown";
import { OverflowMenu, type MenuItem } from "../OverflowMenu";
import { Button, Input, Select } from "../ui";
import { AppIcon, IconBadge } from "../ui/AppIcons";
import { BookLook, bookVars, CourseFiles, LinkBook, MoveThing, NewPage, RemoveBook, RenameBook } from "./BookDialogs";
import { BookGrid } from "./BookGrid";
import { choices, SORTS, type Only, type Sort } from "../../notes/order";
import { BookTree, itemsOf, type Item } from "./BookTree";
import { patchBook } from "../../notes/books";
import { RenewBar, SyncPill, useDiskWatch } from "./DiskBar";
import { Nudge } from "./Nudge";
import { useDrop, useHeld } from "./dnd";
import { NoteEditor } from "./NoteEditor";
import { PopMenu, type Menu } from "./PopMenu";
import type { Shelf } from "./rows";
const CheatSheet = lazy(() => import("./CheatSheet"));
const Studio = lazy(() => import("../../pdf-studio/Embedded"));
const Viewer = lazy(() => import("../MyNotes").then((m) => ({ default: m.Viewer })));
const NotionImport = lazy(() => import("../NotionImportModal"));
const StudyStudio = lazy(() => import("../StudyStudio"));

const VIEW = "havruta.books.inside", SORT = "havruta.books.insideSort";
type Ask = "rename" | "look" | "link" | "remove" | "page" | "course" | "notion" | "study" | null;
/** Opens the name of a folder that was just made. */
const nameIt = (p: string) => void setTimeout(() => document.querySelector<HTMLElement>(`[data-folder="${CSS.escape(p)}"]`)?.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true })), 120);
const wait = <div className="h-60 animate-pulse rounded-2xl bg-slate-100" />;

const FarFile = lazy(() => import("../../sync/FarFile"));
export default function Workspace({ shelf, id, item, into, naming, sheet: wantSheet, nav }: { shelf: Shelf; id: string; item: string | null; /** A folder that was asked for from the shelf, and whether it was just made and needs a name. */ into: string | null; naming?: boolean; sheet: boolean; /** `push`: Back returns to where we are now. */ nav: (hash: string, push?: boolean) => void }) {
  const { t } = useTranslation(), book = shelf.byId.get(id), narrow = useNarrow(1024), tiny = useNarrow(480), small = useNarrow(640), tablet = useNarrow(1280);
  /** A phone or a tablet: the studio takes all of the screen. In half a split screen it opens in its place. */
  const alone = () => tablet && !isSplit();
  useDiskWatch(); useEffect(() => { void recoverNotes().catch(() => 0); }, []);
  const [q, setQ] = useState(""), [pin, setPin] = useState(false), [ask, setAsk] = useState<Ask>(null), [moving, setMoving] = useState<{ x: Thing; name: string } | null>(null), [menu, setMenu] = useState<Menu | null>(null), [sheet, setSheet] = useState(wantSheet), [fresh, setFresh] = useState("");
  useEffect(() => { if (wantSheet) { setSheet(true); nav(bookHref(id, item ?? undefined)); } }, [wantSheet]); // eslint-disable-line react-hooks/exhaustive-deps -- asked for once, then out of the address
  const [foldedPref, setFolded] = useState(() => localStorage.getItem("havruta.notes.list") !== "1"), fold = (x: boolean) => { setFolded(x); localStorage.setItem("havruta.notes.list", x ? "0" : "1"); };
  const [view, setView] = useState(() => (localStorage.getItem(VIEW) === "list" ? "list" : "grid")), grid = view === "grid", [sort, setSort] = useState<Sort>(() => SORTS.find((s) => s === localStorage.getItem(SORT)) ?? "newest"), [wish, setOnly] = useState<Only>("all"), inHref = (path: string) => `${bookHref(id)}${path ? `?in=${encodeURIComponent(path)}` : ""}`;
  const pushed = useRef(false), seen = useRef(""), making = useRef(new Set<string>()), picker = useRef<HTMLInputElement>(null), held = useHeld();
  const { target: drop } = useDrop({ nameOf: (b) => shelf.byId.get(b)?.title ?? "", onFiles: (l, b, f) => void bring(l, b, f) });

  const sel = item, file = book?.files.find((f) => f.id === sel), isNote = !!sel && !file;
  // A query for the next note may still hold the one before it: only the note that was asked for is ever put in an editor.
  const loaded = useLiveQuery(async () => (sel && isNote ? ((await db.notes.get(sel)) ?? null) : null), [sel, isNote]), note = loaded && loaded.id === sel && !loaded.deleted ? loaded : null;
  const rec = useLiveQuery(async () => (file && file.kind !== "pdf" ? await db.myFiles.get(file.id) : undefined), [file?.id, file?.kind]), other = rec && rec.id === sel ? rec : null;
  const here = file ? cleanFolder(file.dir) : note ? cleanFolder(note.folder) : "", [picked, setPicked] = useState<string | null>(into), folder = picked !== null && (!picked || book?.folders.includes(picked)) ? picked : here;
  const was = useRef(sel); useEffect(() => { if (was.current !== sel) { was.current = sel; if (sel) setPicked(null); } }, [sel]);
  useEffect(() => { if (item) return; if (into !== null && naming) { nav(inHref(parentOf(into))); nameIt(into); } else setPicked(into ?? ""); }, [into, item]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Into a folder, or out of it. Back returns. */
  const enter = (path: string) => { setQ(""); setPin(false); setOnly("all"); nav(inHref(path), true); }; const choose = item || !grid ? setPicked : enter;

  const show = useCallback((to: string) => { if (!item) { pushed.current = true; nav(bookHref(id, to), true); } else nav(bookHref(id, to)); }, [item, id, nav]);
  const toList = () => { if (pushed.current) { pushed.current = false; history.back(); } else nav(inHref(here)); };
  useEffect(() => { if (!item) pushed.current = false; }, [item]);
  // Not here: it was moved to another notebook, or an older address named another one.
  const gone = !!item && !!book && !file && !book.notes.some((n) => n.id === item);
  useEffect(() => { if (item && book && !gone) seen.current = item; }, [item, gone, !!book]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!item || !(gone || !book) || making.current.has(item)) return; let on = true; void whereIs(item).then((w) => { if (!on || making.current.has(item)) return; if (seen.current === item) nav(bookHref(id)); /* moved or deleted while it was open: this notebook stays */ else if (w && w.book !== id && shelf.byId.has(w.book)) nav(bookHref(w.book, item)); else if (!w && book) nav(bookHref(id)); }); return () => { on = false; }; }, [gone, item, !!book]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!book) return <div className="mx-auto max-w-lg space-y-3 pt-6"><p className="text-sm text-slate-600">{t("books.missing")}</p><a href="#/notebooks" className="act"><AppIcon n="prev" /> {t("tools.allBooks")}</a></div>;
  const course = book.course, courseId = course?.id ?? GENERAL, nameOf = (x: string) => shelf.byId.get(x)?.title ?? "";
  const openItem = (x: Item) => { if (x.kind === "file" && x.file.kind === "pdf" && alone()) openStudio(fileHref(x.id)); else show(x.id); };
  const openNew = (to: string) => { if (alone()) openStudio(fileHref(to)); else show(to); };
  async function create(title = t("notes.untitled"), body = "", at = folder) {
    // Leave the note that is open before anything is written: what is typed right after the click belongs to the new one.
    const next = crypto.randomUUID(); making.current.add(next); setPin(false); setQ(""); setFresh(next); show(next);
    try { const n = await createNote({ id: next, ...(await placeIn(id)), title, body, folder: at }); diskSoon(next, 60); return n; } finally { setTimeout(() => making.current.delete(next), 2000); }
  }
  const openNote = (n: { id: string; courseId: string; notebookId?: string }) => { const h = noteHref(n); if (h === bookHref(id, n.id)) show(n.id); else nav(h, true); };
  const openTitle = async (title: string) => { const hit = resolveLink(shelf.notes, courseId, title); if (hit) openNote(shelf.notes.find((n) => n.id === hit.id)!); else await create(title); };
  /** A link to a note that isn't there yet makes it, without leaving this one. */
  const newLinked = (title: string) => { if (!resolveLink(shelf.notes, courseId, title)) void placeIn(id).then((p) => createNote({ ...p, title })).then((n) => { diskSoon(n.id); toast(t("notes.linkedMade", { title })); }); };
  async function bring(files: File[], to = id, at = folder) {
    const r = await addFiles(files, to, at), first = r.made[0];
    if (first && to === id && (item || r.made.length === 1)) { if (first.kind === "file" && /\.pdf$/i.test(files.find((f) => /\.pdf$/i.test(f.name))?.name ?? "")) { if (!narrow) show(first.id); } else show(first.id); }
    if (r.tooBig.length) toast(t("myNotes.tooBig", { name: r.tooBig[0] }), 6000); else if (r.bad.length) toast(t("books.fileBad", { names: r.bad.slice(0, 3).join(", ") }), 6000); else if (r.made.length) toast(t("books.added", { count: r.made.length }));
  }
  const makeFolder = () => void newFolder(id, folder, t("books.folderName")).then((p) => { if (item || !grid) setPicked(p); setQ(""); nameIt(p); });
  const add: MenuItem[] = [
    { icon: "file", label: t("books.add.note"), run: () => void create() }, { icon: "pencil", label: t("books.add.canvas"), run: () => setAsk("page") }, { icon: "upload", label: t("books.add.device"), run: () => picker.current?.click() },
    ...(course ? [{ icon: "book", label: t("books.add.course"), run: () => setAsk("course") }] : []), { icon: "folder", label: t("books.add.folder"), run: makeFolder },
  ];
  const more: MenuItem[] = [
    { icon: "printer", label: t("notes.sheet"), run: () => setSheet(true) }, ...(course && !book.extra ? [{ icon: "book", label: t("studio.withPdf"), run: () => setAsk("study") }] : []), ...(book.extra ? [] : [{ icon: "download", label: t("notion.button"), run: () => setAsk("notion") }]),
    { icon: "pencil", label: t("books.rename"), run: () => setAsk("rename") }, { icon: "sun", label: t("books.look"), run: () => setAsk("look") }, { icon: "pin", label: t(book.pinned ? "books.unpin" : "books.pin"), run: () => void patchBook(id, { pinned: !book.pinned }) },
    ...(book.extra ? [{ icon: "cap", label: t("books.link"), run: () => setAsk("link") }, { icon: "trash", label: t("books.remove"), danger: true, run: () => setAsk("remove") }] : []),
  ];
  const close = () => setAsk(null), folded = foldedPref || narrow;
  const toFolder = (p: string) => { pushed.current = false; nav(inHref(p), true); };
  const path = (at: string) => <nav aria-label={t("books.path")} className="nb-path"><button type="button" onClick={() => toFolder("")}><bdi>{book.title}</bdi></button>{at.split("/").filter(Boolean).map((x, i, a) => <span key={i}><i aria-hidden>/</i><button type="button" onClick={() => toFolder(a.slice(0, i + 1).join("/"))}><bdi>{x}</bdi></button></span>)}</nav>;
  const options = [...shelf.notes].filter((n) => n.id !== sel).sort((a, b) => Number(b.courseId === courseId) - Number(a.courseId === courseId) || b.updatedAt - a.updatedAt);
  const used = new Set<string>(), linkable = options.filter((n) => { const k = n.title.trim().toLowerCase(); return resolveLink(shelf.notes, courseId, n.title)?.id === n.id && !/[[\]\n]/.test(n.title) && n.title.trim().length <= 80 && !used.has(k) && !!used.add(k); }).map((n) => { const w = shelf.books.find((b) => b.notes.some((x) => x.id === n.id)); return { id: n.id, title: n.title, where: w?.id === id ? undefined : w?.title }; });
  if (sheet) return <Suspense fallback={wait}><Sheet book={id} name={book.title} onClose={() => setSheet(false)} /></Suspense>;

  // The studio has an editor of its own: this one leaves first, and saves, so two never write the same note.
  if (ask === "study" && course) return <Suspense fallback={wait}><StudyStudio courseId={course.id} courseName={book.title} onClose={close} /></Suspense>;

  const main = note ? <NoteEditor key={note.id} note={note} all={shelf.notes} options={linkable} nameOf={nameOf} fresh={fresh === note.id} onNew={newLinked} onOpen={(n) => openNote(shelf.notes.find((x) => x.id === n.id) ?? n)} onSheet={() => setSheet(true)} courseName={course ? book.title : ""} onList={toList} onUnfold={folded && !narrow ? () => fold(false) : undefined} path={<>{path(cleanFolder(note.folder))}{folded && <OverflowMenu label={t("books.menu", { name: book.title })} items={more} />}</>} />
    : file ? <div className="min-w-0 space-y-2">
      {(file.kind !== "pdf" || tiny) && <div className="flex items-center gap-2"><button type="button" onClick={toList} className="act"><AppIcon n="prev" /> {t("books.toList")}</button>{folded && !narrow && <button type="button" onClick={() => fold(false)} aria-label={t("notes.showList")} title={t("notes.showList")} className="min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="panel" /></button>}{path(cleanFolder(file.dir))}</div>}
      <Suspense fallback={wait}>{file.far ? <FarFile key={file.id} id={file.id} name={file.name} /> : file.kind === "pdf" ? (tiny ? <div className="rounded-2xl bg-slate-50 p-6 text-center"><p className="mb-3 break-words font-medium" dir="auto">{file.name}</p><Button onClick={() => openStudio(fileHref(file.id))}><AppIcon n="pencil" /> {t("pdfst.openHere")}</Button></div> : <Studio key={file.id} id={file.id} onBack={toList} chip={lastOf(cleanFolder(file.dir)) || book.title} onChip={toList} lead={folded && !narrow ? <button type="button" className="ps-h" onClick={() => fold(false)} aria-label={t("notes.showList")} title={t("notes.showList")}><AppIcon n="panel" /></button> : undefined} onOpen={(n) => nav(bookHref(id, n))} />)
        : other && <Viewer key={other.id} f={other} onDelete={() => { if (confirm(t("myNotes.confirmDelete", { name: other.name }))) { nav(bookHref(id)); void db.myFiles.delete(other.id).then(() => diskSoon("", 60)); } }} onToNote={(title, body) => void create(title, body, cleanFolder(other.dir))} />}</Suspense></div>
    : wait;
  // What can be asked for is what is really here: in this folder and in those inside it, or in all of the notebook.
  const pinned = pin && book.notes.some((n) => n.pinToCheatSheet), at = grid && !q.trim() && !pinned ? folder : "", kinds = item ? [] : choices(itemsOf(book).filter((x) => (!at || x.folder === at || x.folder.startsWith(`${at}/`)) && (!pinned || (x.kind === "note" && x.note.pinToCheatSheet))), Date.now()), only = kinds.includes(wish) ? wish : "all";
  const kit = { book, nameOf, sel, folder, q, pinned, sort, only, onShow: openItem, onFolder: choose, onNote: (f: string) => void create(undefined, "", f), onMove: (x: Thing, name: string) => setMoving({ x, name }), onFiles: (l: File[], b: string, f: string) => void bring(l, b, f) };
  const badge = course && <p className="nb-course">{book.extra && <span className="nb-badge"><AppIcon n="cap" /> <bdi>{shelf.byId.get(course.id)?.title ?? course.shortname}</bdi></span>} <a href={`#/course/${encodeURIComponent(course.id)}`} data-to-course>{t("books.toCourse")}</a></p>;
  const search = <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("books.searchIn")} aria-label={t("books.searchIn")} className={item ? undefined : "bk-search"} />;
  const pins = book.notes.some((n) => n.pinToCheatSheet) && <button type="button" aria-pressed={pin} onClick={() => setPin(!pin)} className={item ? `min-h-9 rounded-full px-3 text-xs ring-1 ${pin ? "nb-on ring-transparent" : "bg-white ring-slate-200"}` : "bk-toggle"}><AppIcon n="pin" /> <span>{t("notes.pinnedOnly")}</span></button>;
  const addBtn = (round: boolean) => <Button className={round ? "bk-fab" : "nb-add w-full"} data-add data-fab={round || undefined} aria-haspopup="menu" aria-label={t("books.addTitle")} onClick={(e) => setMenu({ at: e.currentTarget, items: add, label: t("books.addTitle") })}><AppIcon n="plus" /> <span className={round ? "nb-add-word" : undefined}>{t("books.addTitle")}</span></Button>;
  const others = <Others shelf={shelf} id={id} open={!!held} onFiles={(l, b, f) => void bring(l, b, f)} />, options2 = <OverflowMenu label={t("books.menu", { name: book.title })} items={more} />;
  const chosen = folder && <p className="nb-into" data-into-folder><AppIcon n="folderOpen" /> {t("books.into")} <bdi>{folder.replace(/\//g, " / ")}</bdi> <button type="button" onClick={() => setPicked("")} aria-label={t("books.toTop")} title={t("books.toTop")}><AppIcon n="x" /></button></p>;
  const empty = !book.notes.length && !book.files.length && !book.folders.length, up = folder && grid ? parentOf(folder) : null;
  /** The notebook lying open, with nothing of it in use. */
  const table = <div className="nb-table">
    <header className="nb-bar">
      {up === null ? <a href="#/notebooks" className="bk-round" data-all-books aria-label={t("tools.allBooks")} title={t("tools.allBooks")}><AppIcon n="prev" /></a> : <button type="button" className="bk-round" data-up onClick={() => enter(up)} aria-label={t("books.up")} title={t("books.up")}><AppIcon n="prev" /></button>}
      <i aria-hidden className="nb-spine" /><div className="min-w-0 flex-1">{grid && folder && <Steps book={id} title={book.title} folder={folder} nameOf={nameOf} onGo={enter} />}<h1 className="min-w-0 break-words" dir="auto">{grid && folder ? lastOf(folder) : book.title}</h1>{small ? <div className="flex flex-wrap items-center gap-x-3">{!(grid && folder) && badge}<SyncPill /></div> : !(grid && folder) && badge}</div>
      {options2}
    </header>
    <div className="nb-tools">{search}{!empty && <Select value={sort} data-sort onChange={(e) => { const s = e.target.value as Sort; setSort(s); localStorage.setItem(SORT, s); }} aria-label={t("books.sort")} className="bk-sort">{SORTS.map((s) => <option key={s} value={s}>{t(`books.inSorts.${s}`)}</option>)}</Select>}{pins}<div role="group" aria-label={t("books.view")} className="bk-views">{(["grid", "list"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} aria-label={t(`books.insideViews.${v}`)} title={t(`books.insideViews.${v}`)} onClick={() => { setView(v); localStorage.setItem(VIEW, v); }}><AppIcon n={v === "grid" ? "grid" : "menu"} /></button>)}</div>{!small && <SyncPill />}
      {kinds.length > 0 && <div role="group" aria-label={t("books.filter")} className="bk-filters" data-kinds>{kinds.map((k) => <button key={k} type="button" data-only={k} aria-pressed={only === k} onClick={() => setOnly(k)}>{t(k === "all" || k === "recent" ? `books.filters.${k}` : `books.types.${k}`)}</button>)}</div>}</div>
    {empty ? <div className="nb-empty nt-drop" {...drop(id, "")}><IconBadge n="notebook" tone="mint" size={56} /><h2 className="text-lg font-bold">{t("books.start")}</h2><p className="text-sm text-slate-600">{t("books.startNew")}</p>
      <div className="flex flex-wrap justify-center gap-2">{add.map((x) => <button key={x.label} type="button" className="act" onClick={x.run}><AppIcon n={x.icon} /> {x.label}</button>)}</div></div>
      : grid ? <div className="nt-drop nb-floor" {...drop(id, folder)}><BookGrid {...kit} bare={<div className="flex flex-wrap justify-center gap-2">{add.map((x) => <button key={x.label} type="button" className="act" onClick={x.run}><AppIcon n={x.icon} /> {x.label}</button>)}</div>} /></div> : <div className="nb-listing">{chosen}<BookTree {...kit} /></div>}
    {!held && addBtn(true)}{held && <div className="nb-strip">{others}</div>}
  </div>;

  return (
    <WikiContext.Provider value={(title) => void openTitle(title)}>
      <div className="space-y-3" data-notebook={id} style={bookVars(book)}>
        <RenewBar /><Nudge />
        <input ref={picker} type="file" multiple accept={`${ACCEPT},.md,.markdown,.txt`} className="hidden" aria-label={t("books.add.device")} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) void bring(l); }} />
        {!item ? table : <div className={`grid gap-4 ${folded ? "" : "lg:grid-cols-[18rem_minmax(0,1fr)]"}`}>
          {!folded && <aside className="nb-side" aria-label={t("books.contents")}>
            <div className="flex items-center gap-1"><button type="button" className="act" onClick={toList} data-to-table><AppIcon n="prev" /> {t("books.toList")}</button><span className="flex-1" /><button type="button" onClick={() => fold(true)} aria-label={t("notes.hideList")} title={t("notes.hideList")} className="min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="panel" /></button>{options2}</div>
            <div className="nb-head"><i aria-hidden className="nb-spine" /><h2 className="min-w-0 break-words" dir="auto">{book.title}</h2></div>
            {badge}{addBtn(false)}{chosen}{search}{pins}
            <div className="nt-scroll"><BookTree {...kit} /></div>
            {others}<SyncPill />
          </aside>}
          <div className="min-w-0" data-main>{main}</div>
        </div>}
      </div>
      {menu && <PopMenu {...menu} onClose={() => setMenu(null)} />}
      {moving && <MoveThing x={moving.x} name={moving.name} books={shelf.books} onClose={() => setMoving(null)} />}
      {ask === "rename" && <RenameBook book={book} onClose={close} />}{ask === "look" && <BookLook book={book} onClose={close} />}{ask === "link" && <LinkBook book={book} onClose={close} />}{ask === "remove" && <RemoveBook book={book} onDone={() => nav("#/notebooks", true)} onClose={close} />}
      {ask === "page" && <NewPage book={id} folder={folder} onMade={openNew} onClose={close} />}{ask === "course" && course && <CourseFiles course={course} book={id} folder={folder} onMade={(x) => { if (!narrow) show(x); }} onClose={close} />}
      <Suspense fallback={null}>{ask === "notion" && <NotionImport courseId={courseId} onClose={close} onNotes={(n, c) => { close(); if (c === id) show(n); else nav(bookHref(c, n), true); }} onSheet={(c) => { close(); if (c === id) setSheet(true); else nav(`${bookHref(c)}?sheet=1`, true); }} />}</Suspense>
    </WikiContext.Provider>
  );
}
function Sheet({ book, name, onClose }: { book: string; name: string; onClose: () => void }) { const notes = useLiveQuery(async () => (await notesIn(book)).filter((n) => !n.deleted), [book]); return notes ? <CheatSheet notes={notes} courseName={name} onClose={onClose} /> : wait; }

/** The way to this folder. Things can be dropped on every step of it. */
function Steps({ book, title, folder, nameOf, onGo }: { book: string; title: string; folder: string; nameOf: (b: string) => string; onGo: (path: string) => void }) {
  const { t } = useTranslation(), { target } = useDrop({ nameOf }), a = folder.split("/");
  return <nav aria-label={t("books.path")} className="nb-path"><button type="button" data-step="" className="nt-drop" {...target(book, "")} onClick={() => onGo("")}><bdi>{title}</bdi></button>{a.slice(0, -1).map((x, i) => { const p = a.slice(0, i + 1).join("/"); return <span key={p}><i aria-hidden>/</i><button type="button" data-step={p} className="nt-drop" {...target(book, p)} onClick={() => onGo(p)}><bdi>{x}</bdi></button></span>; })}</nav>;
}
/** The other notebooks: a click goes there, and a thing dropped on one moves to it. */
function Others({ shelf, id, open, onFiles }: { shelf: Shelf; id: string; /** Something is being dragged. */ open: boolean; onFiles: (files: File[], book: string, folder: string) => void }) {
  const { t } = useTranslation(), [mine, setMine] = useState(false), { target } = useDrop({ nameOf: (b) => shelf.byId.get(b)?.title ?? "", onFiles });
  const list = shelf.books.filter((b) => b.id !== id).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at); if (!list.length) return null;
  return <details className="nb-others" open={open || mine}><summary onClick={(e) => { e.preventDefault(); setMine(!mine); }}>{t(open ? "books.dropOther" : "notes.otherBooks")}</summary>
    <ul className="nt-list">{list.map((b) => <li key={b.id} className="nt-row nt-drop" style={bookVars(b)} {...target(b.id, "")}><a href={bookHref(b.id)} data-shelf={b.id} draggable={false} className="nt-name"><i aria-hidden className="nt-dot" /><bdi className="min-w-0 flex-1 truncate">{b.title}</bdi><small>{b.notes.length + b.files.length || ""}</small></a></li>)}</ul></details>;
}
