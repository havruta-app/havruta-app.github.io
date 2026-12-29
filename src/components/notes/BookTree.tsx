/** What is in one notebook: folders in folders, notes, pages and files. Everything can be dragged, and everything also has a menu. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { dissolveFolder, Linked, newFolder, renameFile, renameFolder, type Thing } from "../../notes/books";
import { db } from "../../db/db";
import { KIND_ICON, titleFromName } from "../../notes/myFiles";
import { diskSoon } from "../../notes/disk";
import { cleanFolder, duplicateNote, giveFile, lastOf, parentOf, renameLinks } from "../../notes/tree";
import { passes, sorted, stamp, type Only, type Sort } from "../../notes/order";
import { searchTexts } from "../../search/fuzzy";
import { toast } from "../fx";
import type { MenuItem } from "../OverflowMenu";
import { Input } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { drag, useDrop, useHeld } from "./dnd";
import { PopMenu, type Menu } from "./PopMenu";
import type { Book, FileRow, NoteRow } from "./rows";

export type Item = { kind: "note"; id: string; title: string; folder: string; at: number; note: NoteRow } | { kind: "file"; id: string; title: string; folder: string; at: number; file: FileRow };
export const itemsOf = (b: Pick<Book, "notes" | "files">): Item[] => [...b.notes.map((note): Item => ({ kind: "note", id: note.id, title: note.title, folder: cleanFolder(note.folder), at: note.updatedAt, note })), ...b.files.map((file): Item => ({ kind: "file", id: file.id, title: titleFromName(file.name), folder: cleanFolder(file.dir), at: file.at, file }))].sort((a, b) => b.at - a.at);
/** A note to type in, a page to write on by hand, a PDF, or another file. */
export const kindOf = (x: Item) => (x.kind === "note" ? "note" : x.file.paper ? "canvas" : x.file.kind === "pdf" ? "pdf" : "file");
export const iconOf = (x: Item) => (x.kind === "note" ? (x.note.pinToCheatSheet ? "pin" : "file") : x.file.paper ? "pencil" : KIND_ICON[x.file.kind] === "file" ? "book" : KIND_ICON[x.file.kind]);
const OPEN = "havruta.notes.open";
const readOpen = (): string[] => { try { const x = JSON.parse(localStorage.getItem(OPEN) ?? "[]") as unknown; return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []; } catch { return []; } };

export interface TreeProps {
  book: Book; nameOf: (book: string) => string; sel: string | null; /** Where new things go. */ folder: string; q: string; pinned: boolean; sort: Sort; /** Only one kind of thing, from this folder and from those inside it. */ only: Only;
  onShow: (x: Item) => void; onFolder: (path: string) => void; onNote: (folder: string) => void; onMove: (x: Thing, name: string) => void; onFiles: (files: File[], book: string, folder: string) => void;
}
/** Where words are looked for in a notebook, and how much each place counts. */
export const textsOf = (x: Item): [string, number][] => (x.kind === "note" ? [[x.title, 5], [(x.note.body.match(/^#{1,6} .+$/gm) ?? []).join(" "), 2], [`${x.note.tags.join(" ")} ${x.note.unit ?? ""} ${x.folder}`, 2], [x.note.body, 1]] : [[x.title, 5], [x.folder, 2]]);

/** What can be done with a folder or an item: its menu, and changing its name where it stands. For the list and for the sheets. */
export function useActs({ book, folder, onShow, onFolder, onNote, onMove }: TreeProps, hook: { /** A folder has to be seen. */ reveal?: (path: string) => void; renamed?: (from: string, to: string) => void; /** A new folder is chosen, for what comes next. */ choose?: boolean } = {}) {
  const { t } = useTranslation(), [menu, setMenu] = useState<Menu | null>(null), [naming, setNaming] = useState<string | null>(null);
  const failed = (e: unknown) => toast(t(e instanceof Linked ? "books.linked" : "books.failed"), 6000);
  const rename = async (x: Item | string, name: string) => {
    setNaming(null); const to = name.trim();
    if (typeof x === "string") { if (to && to !== lastOf(x)) try { const p = await renameFolder(book.id, x, to); hook.renamed?.(x, p); if (folder === x) onFolder(p); } catch (e) { failed(e); } return; }
    if (!to || to === x.title) return;
    if (x.kind === "note") { await db.notes.update(x.id, { title: to, updatedAt: Date.now() }); await renameLinks(x.id, x.title, to); diskSoon(x.id); } else await renameFile(x.file, to);
  };
  const more = (label: string, make: () => MenuItem[]) => <button type="button" className="nt-more" aria-haspopup="menu" aria-label={label} title={label} onClick={(e) => setMenu({ at: e.currentTarget, items: make(), label })}><AppIcon n="dots" /></button>;
  const itemMenu = (x: Item): MenuItem[] => {
    const fixed = x.kind === "file" && x.file.source === "folder", move: MenuItem = { icon: "folderOpen", label: t("books.moveTo"), run: () => onMove({ kind: x.kind, id: x.id, book: book.id, folder: x.folder }, x.title) };
    if (x.kind === "note") return [{ icon: "pencil", label: t("notes.rename"), run: () => setNaming(x.id) }, move,
      { icon: "copy", label: t("notes.duplicate"), run: () => void duplicateNote(x.id).then((n) => n && onShow({ ...x, id: n.id })) }, { icon: "download", label: t("notes.saveMd"), run: () => void giveFile(x.title, x.note.body) },
      { icon: "trash", label: t("notes.delete"), danger: true, run: () => { const put = (deleted: boolean) => void db.notes.update(x.id, { deleted, updatedAt: Date.now() }).then(() => diskSoon("", 60)); put(true); toast(t("notes.deleted"), 8000, { label: t("dnd.undo"), run: () => put(false) }); } }];
    return [...(fixed ? [] : [{ icon: "pencil", label: t("notes.rename"), run: () => setNaming(x.id) }, move]), { icon: "trash", label: t("myNotes.delete"), danger: true, run: () => void dropFile(x.file) }];
  };
  const dropFile = async (f: FileRow) => {
    if (!confirm(t("myNotes.confirmDelete", { name: f.name }))) return; const was = await db.myFiles.get(f.id); await db.myFiles.delete(f.id); diskSoon("", 60);
    toast(t(f.source === "folder" ? "myNotes.deletedFolder" : "myNotes.deleted"), 8000, was && { label: t("dnd.undo"), run: () => void db.myFiles.put(was).then(() => diskSoon("", 60)) });
  };
  const folderMenu = (path: string): MenuItem[] => [
    { icon: "plus", label: t("notes.newHere"), run: () => { hook.reveal?.(path); onNote(path); } }, { icon: "folder", label: t("notes.newFolder"), run: () => void newFolder(book.id, path, t("books.folderName")).then((p) => { hook.reveal?.(path); onFolder(hook.choose ? p : path); setNaming(`/${p}`); }) },
    { icon: "pencil", label: t("notes.rename"), run: () => setNaming(`/${path}`) }, { icon: "folderOpen", label: t("books.moveTo"), run: () => onMove({ kind: "folder", book: book.id, path }, lastOf(path)) },
    { icon: "trash", label: t("books.removeFolder"), run: () => void dissolveFolder(book.id, path).then(() => { if (folder === path) onFolder(parentOf(path)); toast(t("books.folderRemoved")); }, failed) },
  ];
  const keys = (id: string) => (e: React.KeyboardEvent) => { if (e.key === "F2") { e.preventDefault(); setNaming(id); } };
  return { menu, closeMenu: () => setMenu(null), naming, more, itemMenu, folderMenu, rename, keys };
}

export function BookTree(p: TreeProps) {
  const { book, nameOf, sel, folder, q, pinned, sort, only, onShow, onFolder, onFiles } = p, { t, i18n } = useTranslation(), [open, setOpen] = useState(() => new Set(readOpen())), held = useHeld();
  const items = useMemo(() => sorted(itemsOf(book), sort, new Intl.Collator(i18n.language, { numeric: true })), [book, sort, i18n.language]), when = useMemo(() => stamp(i18n.language, { dateStyle: "short" }), [i18n.language]);
  const keep = (n: Set<string>) => { setOpen(n); try { localStorage.setItem(OPEN, JSON.stringify([...n].slice(-300))); } catch { /* not remembered */ } };
  const key = (path: string) => `${book.id}/${path}`, flip = (path: string, on = !open.has(key(path))) => { const n = new Set(open); if (on) n.add(key(path)); else n.delete(key(path)); keep(n); };
  const { target } = useDrop({ nameOf, onFiles, onHover: (k) => { const [b, path] = k.split("\n"); if (b === book.id && path) flip(path, true); } });
  // The folders on the way to the open item, or to a folder that was just made, are open.
  const here = items.find((x) => x.id === sel)?.folder ?? "";
  useEffect(() => { const n = new Set(open); for (const start of [here, parentOf(folder)]) for (let p = start; p; p = parentOf(p)) n.add(key(p)); if (n.size !== open.size) keep(n); }, [here, sel, folder]); // eslint-disable-line react-hooks/exhaustive-deps

  const { menu, closeMenu, naming, more, itemMenu, folderMenu, rename, keys } = useActs(p, { choose: true, reveal: (path) => flip(path, true), renamed: (a, b) => { const n = new Set(open); if (n.has(key(a))) { n.add(key(b)); keep(n); } } });
  const row = (x: Item, where?: string) => (
    <li key={x.id} className="nt-row" data-on={x.id === sel || undefined} {...(naming === x.id || (x.kind === "file" && (x.file.far || x.file.source === "folder")) ? {} : drag({ kind: x.kind, id: x.id, book: book.id, folder: x.folder }, x.title))}>
      {naming === x.id ? <Naming icon={iconOf(x)} name={x.title} label={t("notes.rename")} onDone={(v) => void rename(x, v)} /> : <>
        <button type="button" {...(x.kind === "note" ? { "data-note": x.id } : { "data-file": x.id })} data-kind={kindOf(x)} onClick={() => onShow(x)} onKeyDown={keys(x.id)} aria-current={x.id === sel ? "true" : undefined} className="nt-name">
          <AppIcon n={iconOf(x)} /><span className="min-w-0 flex-1"><bdi className="block truncate">{x.title}</bdi><small className="block truncate">{where || [t(`books.kind.${kindOf(x)}`), x.kind === "note" ? x.note.unit : x.file.far ? t("devices.far.inCloud") : x.file.source === "folder" ? t("myNotes.fromFolder") : "", when(x.at)].filter(Boolean).join(" · ")}</small></span>
        </button>{!(x.kind === "file" && x.file.far) && more(t("notes.fileMenu", { title: x.title }), () => itemMenu(x))}</>}
    </li>);
  const kids = useMemo(() => { const m = new Map<string, string[]>(), c = new Intl.Collator(i18n.language, { numeric: true }); for (const f of book.folders) m.set(parentOf(f), [...(m.get(parentOf(f)) ?? []), f]); for (const l of m.values()) l.sort((a, b) => c.compare(lastOf(a), lastOf(b))); return m; }, [book, i18n.language]);
  const count = (path: string) => items.filter((x) => x.folder === path || x.folder.startsWith(`${path}/`)).length;
  const branch = (at: string): ReactNode => (
    <ul className="nt-list">
      {(kids.get(at) ?? []).map((path) => { const on = open.has(key(path)), n = count(path), name = lastOf(path); return (
        <li key={path} {...(naming === `/${path}` ? {} : drag({ kind: "folder", book: book.id, path }, name))} {...target(book.id, path)} className="nt-drop">
          <div className="nt-row" data-into={folder === path || undefined}>{naming === `/${path}` ? <Naming icon="folder" name={name} label={t("notes.folderName")} onDone={(v) => void rename(path, v)} /> : <>
            <button type="button" data-folder={path} aria-expanded={on} onClick={() => { flip(path); onFolder(path); }} onKeyDown={keys(`/${path}`)} className="nt-name"><span className="nt-turn" data-on={on || undefined}><AppIcon n="chevron" /></span><AppIcon n={on ? "folderOpen" : "folder"} /><bdi className="min-w-0 flex-1 truncate">{name}</bdi><small>{n || ""}</small></button>{more(t("notes.folderMenu", { name }), () => folderMenu(path))}</>}</div>
          {on && (n || kids.has(path) ? branch(path) : <p className="nt-none">{t("notes.emptyFolder")}</p>)}
        </li>); })}
      {items.filter((x) => x.folder === at).map((x) => row(x))}
    </ul>);
  const now = Date.now(), list = items.filter((x) => (!pinned || (x.kind === "note" && x.note.pinToCheatSheet)) && passes(x, only, now));
  const hits = q.trim() ? searchTexts(q, list, textsOf, (x) => x.at).list : list;

  return (
    <div className="nt" data-tree onContextMenu={(e) => { const b = (e.target as HTMLElement).closest(".nt-row")?.querySelector<HTMLElement>(".nt-more"); if (b) { e.preventDefault(); b.click(); } }}>
      {q.trim() || pinned || only !== "all" ? (hits.length ? <ul className="nt-list">{hits.map((x) => row(x, only === "all" ? x.folder.replace(/\//g, " / ") : [x.folder.replace(/\//g, " / "), when(x.at)].filter(Boolean).join(" · ")))}</ul> : <p className="nt-none">{t("notes.noneFound")}</p>) : (
        <div className="nt-root nt-drop" data-root {...target(book.id, "")}>
          {items.length || book.folders.length ? branch("") : <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">{t("books.emptyBook")}</p>}
          {held && held.book === book.id && (held.kind === "folder" ? parentOf(held.path) : held.folder) !== "" && <p className="nt-top" data-top><AppIcon n="notebook" /> {t("books.toTop")}</p>}
        </div>)}
      {menu && <PopMenu {...menu} onClose={closeMenu} />}
    </div>
  );
}

/** A name being changed where it stands. Enter or a click elsewhere keeps it, Escape does not. */
export function Naming({ icon, name, label, onDone }: { icon: string; name: string; label: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(name), done = useRef(false), end = (x: string) => { if (done.current) return; done.current = true; onDone(x); };
  return <span className="nt-name"><AppIcon n={icon} /><Input autoFocus data-naming dir="auto" value={v} maxLength={120} aria-label={label} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(v)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter") { e.preventDefault(); end(v); } if (e.key === "Escape") { e.stopPropagation(); end(name); } }} /></span>;
}
