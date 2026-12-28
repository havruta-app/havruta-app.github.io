/** One notebook: its files at the side, and the note, page or file that is open. The address says what is open. */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { addFiles } from "../../notes/addFiles";
import { newFolder, whereIs, type Thing } from "../../notes/books";
import { diskSoon } from "../../notes/disk";
import { ACCEPT } from "../../notes/myFiles";
import { recoverNotes } from "../../notes/rescue";
import { bookHref, cleanFolder, createNote, GENERAL, lastOf, noteHref, notesIn, placeIn, resolveLink } from "../../notes/tree";
import { fileHref, openStudio } from "../../pdf-studio/open";
import { useNarrow } from "../../workspace/pane";
import { isSplit } from "../../workspace/workspaceStore";
import { toast } from "../fx";
import { WikiContext } from "../Markdown";
import { OverflowMenu, type MenuItem } from "../OverflowMenu";
import { Button, Input } from "../ui";
import { AppIcon, IconBadge } from "../ui/AppIcons";
import { BookLook, bookVars, CourseFiles, LinkBook, MoveThing, NewPage, RemoveBook, RenameBook } from "./BookDialogs";
import { BookTree, type Item } from "./BookTree";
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

type Ask = "rename" | "look" | "link" | "remove" | "page" | "course" | "notion" | "study" | null;
/** Opens the name of a folder that was just made. */
const nameIt = (p: string) => void setTimeout(() => document.querySelector<HTMLElement>(`[data-folder="${CSS.escape(p)}"]`)?.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true })), 120);
const wait = <div className="h-60 animate-pulse rounded-2xl bg-slate-100" />;

export default function Workspace({ shelf, id, item, into, naming, sheet: wantSheet, nav }: { shelf: Shelf; id: string; item: string | null; /** A folder that was asked for from the shelf, and whether it was just made and needs a name. */ into: string | null; naming?: boolean; sheet: boolean; /** `push`: Back returns to where we are now. */ nav: (hash: string, push?: boolean) => void }) {
  const { t } = useTranslation(), book = shelf.byId.get(id), narrow = useNarrow(1024), tiny = useNarrow(480), tablet = useNarrow(1280);
  /** A phone or a tablet: the studio takes all of the screen. In half a split screen it opens in its place. */
  const alone = () => tablet && !isSplit();
  useDiskWatch(); useEffect(() => { void recoverNotes().catch(() => 0); }, []);
  const [q, setQ] = useState(""), [pin, setPin] = useState(false), [ask, setAsk] = useState<Ask>(null), [moving, setMoving] = useState<{ x: Thing; name: string } | null>(null), [menu, setMenu] = useState<Menu | null>(null), [sheet, setSheet] = useState(wantSheet), [fresh, setFresh] = useState("");
  useEffect(() => { if (wantSheet) { setSheet(true); nav(bookHref(id, item ?? undefined)); } }, [wantSheet]); // eslint-disable-line react-hooks/exhaustive-deps -- asked for once, then out of the address
  const [foldedPref, setFolded] = useState(() => localStorage.getItem("havruta.notes.list") === "0"), fold = (x: boolean) => { setFolded(x); localStorage.setItem("havruta.notes.list", x ? "0" : "1"); };
  const pushed = useRef(false), seen = useRef(""), making = useRef(new Set<string>()), picker = useRef<HTMLInputElement>(null), held = useHeld();

  // With room for both, the last note is open until something is chosen.
  const latest = useMemo(() => (book && !narrow ? [...book.notes].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id : undefined), [narrow, !!book]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = item ?? (latest && book?.notes.some((n) => n.id === latest) ? latest : null), file = book?.files.find((f) => f.id === sel), isNote = !!sel && !file;
  // A query for the next note may still hold the one before it: only the note that was asked for is ever put in an editor.
  const loaded = useLiveQuery(async () => (sel && isNote ? ((await db.notes.get(sel)) ?? null) : null), [sel, isNote]), note = loaded && loaded.id === sel && !loaded.deleted ? loaded : null;
  const rec = useLiveQuery(async () => (file && file.kind !== "pdf" ? await db.myFiles.get(file.id) : undefined), [file?.id, file?.kind]), other = rec && rec.id === sel ? rec : null;
  const here = file ? cleanFolder(file.dir) : note ? cleanFolder(note.folder) : "", [picked, setPicked] = useState<string | null>(into), folder = picked !== null && (!picked || book?.folders.includes(picked)) ? picked : here;
  const was = useRef(sel); useEffect(() => { if (was.current !== sel) { was.current = sel; setPicked(null); } }, [sel]);
  useEffect(() => { if (into === null) return; setPicked(into); if (naming) { nameIt(into); nav(bookHref(id)); } }, [into]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = useCallback((to: string) => { if (narrow && !item) { pushed.current = true; nav(bookHref(id, to), true); } else nav(bookHref(id, to)); }, [narrow, item, id, nav]);
  const toList = () => { if (pushed.current) { pushed.current = false; history.back(); } else nav(bookHref(id)); };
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
    if (first && to === id) { if (first.kind === "file" && /\.pdf$/i.test(files.find((f) => /\.pdf$/i.test(f.name))?.name ?? "")) { if (!narrow) show(first.id); } else show(first.id); }
    if (r.tooBig.length) toast(t("myNotes.tooBig", { name: r.tooBig[0] }), 6000); else if (r.bad.length) toast(t("books.fileBad", { names: r.bad.slice(0, 3).join(", ") }), 6000); else if (r.made.length) toast(t("books.added", { count: r.made.length }));
  }
  const makeFolder = () => void newFolder(id, folder, t("books.folderName")).then((p) => { setPicked(p); setQ(""); nameIt(p); });
  const add: MenuItem[] = [
    { icon: "file", label: t("books.add.note"), run: () => void create() }, { icon: "pencil", label: t("books.add.canvas"), run: () => setAsk("page") }, { icon: "upload", label: t("books.add.device"), run: () => picker.current?.click() },
    ...(course ? [{ icon: "book", label: t("books.add.course"), run: () => setAsk("course") }] : []), { icon: "folder", label: t("books.add.folder"), run: makeFolder },
  ];
  const more: MenuItem[] = [
    { icon: "printer", label: t("notes.sheet"), run: () => setSheet(true) }, ...(course && !book.extra ? [{ icon: "book", label: t("studio.withPdf"), run: () => setAsk("study") }] : []), ...(book.extra ? [] : [{ icon: "download", label: t("notion.button"), run: () => setAsk("notion") }]),
    { icon: "pencil", label: t("books.rename"), run: () => setAsk("rename") }, { icon: "sun", label: t("books.look"), run: () => setAsk("look") }, { icon: "pin", label: t(book.pinned ? "books.unpin" : "books.pin"), run: () => void patchBook(id, { pinned: !book.pinned }) },
    ...(book.extra ? [{ icon: "cap", label: t("books.link"), run: () => setAsk("link") }, { icon: "trash", label: t("books.remove"), danger: true, run: () => setAsk("remove") }] : []),
  ];
  const close = () => setAsk(null), folded = foldedPref && !!sel && !narrow, reading = !!item && (note || file || making.current.has(item));
  const path = (at: string) => <nav aria-label={t("books.path")} className="nb-path"><button type="button" onClick={() => { setPicked(""); if (narrow) toList(); }}><bdi>{book.title}</bdi></button>{at.split("/").filter(Boolean).map((x, i, a) => <span key={i}><i aria-hidden>/</i><button type="button" onClick={() => { setPicked(a.slice(0, i + 1).join("/")); if (narrow) toList(); }}><bdi>{x}</bdi></button></span>)}</nav>;
  const options = [...shelf.notes].filter((n) => n.id !== sel).sort((a, b) => Number(b.courseId === courseId) - Number(a.courseId === courseId) || b.updatedAt - a.updatedAt);
  const used = new Set<string>(), linkable = options.filter((n) => { const k = n.title.trim().toLowerCase(); return resolveLink(shelf.notes, courseId, n.title)?.id === n.id && !/[[\]\n]/.test(n.title) && n.title.trim().length <= 80 && !used.has(k) && !!used.add(k); }).map((n) => { const w = shelf.books.find((b) => b.notes.some((x) => x.id === n.id)); return { id: n.id, title: n.title, where: w?.id === id ? undefined : w?.title }; });
  if (sheet) return <Suspense fallback={wait}><Sheet book={id} name={book.title} onClose={() => setSheet(false)} /></Suspense>;

  // The studio has an editor of its own: this one leaves first, and saves, so two never write the same note.
  if (ask === "study" && course) return <Suspense fallback={wait}><StudyStudio courseId={course.id} courseName={book.title} onClose={close} /></Suspense>;

  const main = note ? <NoteEditor key={note.id} note={note} all={shelf.notes} options={linkable} nameOf={nameOf} fresh={fresh === note.id} onNew={newLinked} onOpen={(n) => openNote(shelf.notes.find((x) => x.id === n.id) ?? n)} onSheet={() => setSheet(true)} courseName={course ? book.title : ""} onList={toList} onUnfold={folded ? () => fold(false) : undefined} path={path(cleanFolder(note.folder))} />
    : file ? <div className="min-w-0 space-y-2">
      {(file.kind !== "pdf" || tiny) && <div className="flex items-center gap-2">{narrow ? <button type="button" onClick={toList} className="act"><AppIcon n="prev" /> {t("books.toList")}</button> : folded && <button type="button" onClick={() => fold(false)} aria-label={t("notes.showList")} title={t("notes.showList")} className="min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="panel" /></button>}{path(cleanFolder(file.dir))}</div>}
      <Suspense fallback={wait}>{file.kind === "pdf" ? (tiny ? <div className="rounded-2xl bg-slate-50 p-6 text-center"><p className="mb-3 break-words font-medium" dir="auto">{file.name}</p><Button onClick={() => openStudio(fileHref(file.id))}><AppIcon n="pencil" /> {t("pdfst.openHere")}</Button></div> : <Studio key={file.id} id={file.id} onBack={narrow ? toList : () => nav(bookHref(id))} chip={lastOf(cleanFolder(file.dir)) || book.title} onChip={() => { setPicked(cleanFolder(file.dir)); if (narrow) toList(); else if (folded) fold(false); }} lead={folded ? <button type="button" className="ps-h" onClick={() => fold(false)} aria-label={t("notes.showList")} title={t("notes.showList")}><AppIcon n="panel" /></button> : undefined} onOpen={(n) => nav(bookHref(id, n))} />)
        : other && <Viewer key={other.id} f={other} onDelete={() => { if (confirm(t("myNotes.confirmDelete", { name: other.name }))) { nav(bookHref(id)); void db.myFiles.delete(other.id); } }} onToNote={(title, body) => void create(title, body, cleanFolder(other.dir))} />}</Suspense></div>
    : sel ? wait : (
      <div className="nb-empty"><IconBadge n="notebook" tone="mint" size={56} /><h2 className="text-lg font-bold">{t("books.start")}</h2><p className="text-sm text-slate-600">{t("books.startText")}</p>
        <div className="flex flex-wrap justify-center gap-2">{add.slice(0, course ? 4 : 3).map((x) => <button key={x.label} type="button" className="act" onClick={x.run}><AppIcon n={x.icon} /> {x.label}</button>)}</div></div>);

  return (
    <WikiContext.Provider value={(title) => void openTitle(title)}>
      <div className="space-y-3" data-notebook={id} style={bookVars(book)}>
        <RenewBar /><Nudge />
        <div className={`grid gap-4 ${folded ? "" : "lg:grid-cols-[18rem_minmax(0,1fr)]"}`}>
          {!folded && !(narrow && reading) && <aside className="nb-side" aria-label={t("books.contents")}>
            <div className="flex items-center gap-1"><a href="#/notebooks" className="act" data-all-books><AppIcon n="prev" /> {t("tools.allBooks")}</a><span className="flex-1" />{!narrow && sel && <button type="button" onClick={() => fold(true)} aria-label={t("notes.hideList")} title={t("notes.hideList")} className="min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="panel" /></button>}<OverflowMenu label={t("books.menu", { name: book.title })} items={more} /></div>
            <div className="nb-head"><i aria-hidden className="nb-spine" /><h1 className="min-w-0 break-words" dir="auto">{book.title}</h1></div>
            {course && <p className="nb-course">{book.extra && <span className="nb-badge"><AppIcon n="cap" /> <bdi>{shelf.byId.get(course.id)?.title ?? course.shortname}</bdi></span>} <a href={`#/course/${encodeURIComponent(course.id)}`} data-to-course>{t("books.toCourse")}</a></p>}
            <Button className={narrow ? "bk-fab" : "nb-add w-full"} data-add data-fab={narrow || undefined} aria-haspopup="menu" aria-label={t("books.addTitle")} onClick={(e) => setMenu({ at: e.currentTarget, items: add, label: t("books.addTitle") })}><AppIcon n="plus" /> <span className={narrow ? "nb-add-word" : undefined}>{t("books.addTitle")}</span></Button>
            {folder && <p className="nb-into" data-into-folder><AppIcon n="folderOpen" /> {t("books.into")} <bdi>{folder.replace(/\//g, " / ")}</bdi> <button type="button" onClick={() => setPicked("")} aria-label={t("books.toTop")} title={t("books.toTop")}><AppIcon n="x" /></button></p>}
            <input ref={picker} type="file" multiple accept={`${ACCEPT},.md,.markdown,.txt`} className="hidden" aria-label={t("books.add.device")} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) void bring(l); }} />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("books.searchIn")} aria-label={t("books.searchIn")} />
            {book.notes.some((n) => n.pinToCheatSheet) && <button type="button" aria-pressed={pin} onClick={() => setPin(!pin)} className={`min-h-9 rounded-full px-3 text-xs ring-1 ${pin ? "nb-on ring-transparent" : "bg-white ring-slate-200"}`}><AppIcon n="pin" /> {t("notes.pinnedOnly")}</button>}
            <div className="nt-scroll"><BookTree book={book} nameOf={nameOf} sel={sel} folder={folder} q={q} pinned={pin && book.notes.some((n) => n.pinToCheatSheet)} onShow={openItem} onFolder={setPicked} onNote={(f) => void create(undefined, "", f)} onMove={(x, name) => setMoving({ x, name })} onFiles={(l, b, f) => void bring(l, b, f)} /></div>
            <Others shelf={shelf} id={id} open={!!held} onFiles={(l, b, f) => void bring(l, b, f)} />
            <SyncPill />
          </aside>}
          {(!narrow || reading) && <div className="min-w-0" data-main>{main}</div>}
        </div>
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

/** The other notebooks: a click goes there, and a thing dropped on one moves to it. */
function Others({ shelf, id, open, onFiles }: { shelf: Shelf; id: string; /** Something is being dragged. */ open: boolean; onFiles: (files: File[], book: string, folder: string) => void }) {
  const { t } = useTranslation(), [mine, setMine] = useState(false), { target } = useDrop({ nameOf: (b) => shelf.byId.get(b)?.title ?? "", onFiles });
  const list = shelf.books.filter((b) => b.id !== id).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at); if (!list.length) return null;
  return <details className="nb-others" open={open || mine}><summary onClick={(e) => { e.preventDefault(); setMine(!mine); }}>{t(open ? "books.dropOther" : "notes.otherBooks")}</summary>
    <ul className="nt-list">{list.map((b) => <li key={b.id} className="nt-row nt-drop" style={bookVars(b)} {...target(b.id, "")}><a href={bookHref(b.id)} data-shelf={b.id} draggable={false} className="nt-name"><i aria-hidden className="nt-dot" /><bdi className="min-w-0 flex-1 truncate">{b.title}</bdi><small>{b.notes.length + b.files.length || ""}</small></a></li>)}</ul></details>;
}
