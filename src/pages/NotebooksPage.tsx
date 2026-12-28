/** The notebooks: `#/notebooks` is the shelf, `#/notebooks/<notebook>/<item>` one of them. Older addresses (`#/notes…`) lead here. */
import "../components/notes/notes.css";
import "../components/notes/books.css";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DegreeSwitch } from "../components/Degrees";
import { fromUrl, segments, useSticky } from "../components/hooks";
import { BookLook, bookVars, LinkBook, NewBook, RemoveBook, RenameBook } from "../components/notes/BookDialogs";
import { itemsOf } from "../components/notes/BookTree";
import { RenewBar, SyncPill, useDiskWatch } from "../components/notes/DiskBar";
import { useDrop } from "../components/notes/dnd";
import { PopMenu, type Menu } from "../components/notes/PopMenu";
import { useShelf, type Book, type Shelf as Data } from "../components/notes/rows";
import { Button, Input, PageTitle, Select } from "../components/ui";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
import { addFiles } from "../notes/addFiles";
import { patchBook } from "../notes/books";
import { bookHref, GENERAL } from "../notes/tree";
import { matchesCourse } from "../courses/arrange";
import { useLens } from "../grades/degreeStore";
import { searchTexts } from "../search/fuzzy";
import { usePane } from "../workspace/pane";
import { toast } from "../components/fx";
const Workspace = lazy(() => import("../components/notes/Workspace"));
const FolderSummary = lazy(() => import("../components/NotesFolderStatus").then((m) => ({ default: m.FolderSummary })));

export function NotebooksPage() {
  const pane = usePane(), [hash, setHash] = useState(pane.hash), shelf = useShelf();
  // On the way to another screen this one is still here for a moment, and must not read that address as a notebook.
  useEffect(() => { const read = () => { const h = pane.hash(); if (/^#\/note(book)?s\b/.test(h)) setHash(h); }; read(); return pane.listen(read); }, [pane]);
  const nav = useCallback((h: string, push = false) => { if (push) location.hash = h; else { pane.replace(h); setHash(pane.hash()); } }, [pane]);
  const [page, a, b] = segments(hash), q = new URLSearchParams(hash.split("?")[1]);
  // `#/notes`, `#/notes?general=1` and `#/notes?note=<id>`: saved links, older cards and help pages.
  const old = page === "notes" ? (q.get("note") || q.has("general") ? bookHref(GENERAL, q.get("note") ?? undefined) : "#/notebooks") : null;
  const sheet = q.get("sheet") === "1";
  useEffect(() => { if (old) { nav(old); dispatchEvent(new HashChangeEvent("hashchange")); } }, [old, nav]);
  const wait = <div aria-hidden className="h-60 animate-pulse rounded-2xl bg-slate-100" />;
  if (!shelf || old) return wait;
  return a ? <Suspense fallback={wait}><Workspace key={a} shelf={shelf} id={fromUrl(a)} item={b ? fromUrl(b) : null} sheet={sheet} nav={nav} /></Suspense> : <Shelf shelf={shelf} />;
}

const FILTERS = ["all", "courses", "personal", "pinned", "recent"] as const, SORTS = ["edited", "name", "semester"] as const, RECENT = 14 * 86_400_000;
type Filter = (typeof FILTERS)[number]; type Sort = (typeof SORTS)[number];
type Ask = { kind: "rename" | "look" | "link" | "remove"; id: string } | { kind: "new" } | null;

function Shelf({ shelf }: { shelf: Data }) {
  const { t, i18n } = useTranslation(), lang = i18n.language, lens = useLens(), [q, setQ] = useState(""), [filterRaw, setFilter] = useSticky("books.filter", "all"), [sortRaw, setSort] = useSticky("books.sort", "edited"), [view, setView] = useState(() => (localStorage.getItem("havruta.books.view") === "list" ? "list" : "grid")), [ask, setAsk] = useState<Ask>(null), [pop, setPop] = useState<Menu | null>(null);
  const filter = (FILTERS as readonly string[]).includes(filterRaw) ? (filterRaw as Filter) : "all", sort = (SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as Sort) : "edited";
  useDiskWatch();
  const bring = async (l: File[], b: string, f: string) => { const r = await addFiles(l, b, f); toast(r.made.length ? t("books.added", { count: r.made.length }) : t("books.fileBad", { names: [...r.bad, ...r.tooBig].slice(0, 3).join(", ") }), 5000); };
  const { target } = useDrop({ nameOf: (b) => shelf.byId.get(b)?.title ?? "", onFiles: (l, b, f) => void bring(l, b, f) });
  const now = Date.now(), coll = useMemo(() => new Intl.Collator(lang, { numeric: true }), [lang]), when = useMemo(() => new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" }), [lang]);
  if (!lens.ready) return null;
  const mine = shelf.books.filter((b) => !b.course || lens.sees(b.course.id));
  const list = mine.filter((b) => (filter === "courses" ? !!b.course : filter === "personal" ? !b.course : filter === "pinned" ? b.pinned : filter === "recent" ? b.at > now - RECENT && b.notes.length + b.files.length > 0 : true))
    .filter((b) => !q.trim() || matchesCourse(q, b.title, b.course?.fullname, b.course?.shortname, b.course?.courseCode))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (sort === "name" ? 0 : sort === "semester" ? (b.course?.semester ?? "").localeCompare(a.course?.semester ?? "") : Number(b.notes.length + b.files.length > 0) - Number(a.notes.length + a.files.length > 0) || b.at - a.at) || coll.compare(a.title, b.title));
  const inside = new Set(mine.map((b) => b.id)), all = mine.flatMap((b) => itemsOf(b).map((x) => ({ x, b })));
  const found = q.trim() ? searchTexts(q, all, ({ x }) => (x.kind === "note" ? [[x.title, 5], [`${x.note.tags.join(" ")} ${x.note.unit ?? ""} ${x.folder}`, 2], [x.note.body, 1]] : [[x.title, 5], [x.folder, 2]]), ({ x }) => x.at).list.slice(0, 30) : [];
  const dirs = q.trim() ? mine.flatMap((b) => b.folders.filter((f) => matchesCourse(q, f.split("/").pop()!)).map((f) => ({ b, f }))).slice(0, 10) : [];
  const recent = !q.trim() && filter === "all" ? all.sort((a, b) => b.x.at - a.x.at).slice(0, 4) : [];
  const menu = (b: Book) => [
    { icon: "pencil", label: t("books.rename"), run: () => setAsk({ kind: "rename", id: b.id }) }, { icon: "sun", label: t("books.look"), run: () => setAsk({ kind: "look", id: b.id }) }, ...(b.extra ? [{ icon: "cap", label: t("books.link"), run: () => setAsk({ kind: "link", id: b.id }) }] : []),
    { icon: "pin", label: t(b.pinned ? "books.unpin" : "books.pin"), run: () => void patchBook(b.id, { pinned: !b.pinned }) }, ...(b.extra ? [{ icon: "trash", label: t("books.remove"), danger: true, run: () => setAsk({ kind: "remove", id: b.id }) }] : []),
  ];
  const count = (b: Book) => [b.folders.length ? t("books.folders", { count: b.folders.length }) : "", t("books.items", { count: b.notes.length + b.files.length })].filter(Boolean).join(" · ");
  const asked = ask && ask.kind !== "new" ? shelf.byId.get(ask.id) : undefined, close = () => setAsk(null);
  const itemRow = ({ x, b }: (typeof all)[number]) => <li key={x.id}><a href={bookHref(b.id, x.id)} data-found={x.id} className="flex min-h-11 items-center gap-3 px-1 py-2 hover:bg-slate-50" style={bookVars(b)}><i aria-hidden className="nt-dot" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800"><bdi>{x.title || t("tools.untitled")}</bdi></span><small className="block truncate text-xs text-slate-500">{[b.title, x.folder.replace(/\//g, " / ")].filter(Boolean).join(" · ")}</small></span><small className="shrink-0 text-xs text-slate-500">{when.format(x.at)}</small></a></li>;

  return (
    <div data-tour="tools" data-books-shelf className="mx-auto max-w-5xl space-y-4">
      <header className="flex flex-wrap items-center gap-2"><PageTitle n="notebook" tone="mint" className="flex-1">{t("nav.notebooks")}</PageTitle><SyncPill /><Button onClick={() => setAsk({ kind: "new" })} data-new-book><AppIcon n="plus" /> {t("books.new")}</Button></header>
      <RenewBar />
      <DegreeSwitch tracks={lens.tracks} view={lens.view} onView={(v) => void lens.setView(v)} />
      <div data-tools-bar className="flex flex-wrap items-center gap-2">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("books.search")} aria-label={t("books.search")} className="bk-search" />
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t("books.sort")} className="bk-sort">{SORTS.map((s) => <option key={s} value={s}>{t(`books.sorts.${s}`)}</option>)}</Select>
        <div role="group" aria-label={t("books.view")} className="bk-views">{(["grid", "list"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} aria-label={t(`books.views.${v}`)} title={t(`books.views.${v}`)} onClick={() => { setView(v); localStorage.setItem("havruta.books.view", v); }} ><AppIcon n={v === "grid" ? "grid" : "menu"} /></button>)}</div>
        <div role="group" aria-label={t("books.filter")} className="bk-filters">{FILTERS.map((f) => <button key={f} type="button" data-filter={f} aria-pressed={filter === f} onClick={() => setFilter(f)} >{t(`books.filters.${f}`)}</button>)}</div>
      </div>
      {(found.length > 0 || dirs.length > 0) && <section className="card rounded-2xl bg-white p-3"><h2 className="text-sm font-semibold text-slate-700">{t("books.found")}</h2><ul className="rows">
        {dirs.map(({ b, f }) => <li key={`${b.id}/${f}`}><a href={bookHref(b.id)} className="flex min-h-11 items-center gap-3 px-1 text-sm" style={bookVars(b)}><AppIcon n="folder" /><span className="min-w-0 flex-1 truncate font-medium"><bdi>{f.replace(/\//g, " / ")}</bdi></span><small className="truncate text-xs text-slate-500">{b.title}</small></a></li>)}{found.map(itemRow)}</ul></section>}
      {recent.length > 1 && <section className="card rounded-2xl bg-white p-3"><h2 className="text-sm font-semibold text-slate-700">{t("books.recent")}</h2><ul className="rows" data-recent>{recent.map(itemRow)}</ul></section>}
      {list.length ? <ul className={view === "grid" ? "bk-grid" : "bk-list card"} data-books={view}>{list.map((b) => (
        <li key={b.id} data-book={b.id} data-tool-course={b.course && !b.extra ? "" : undefined} style={bookVars(b)} className="nt-drop" {...target(b.id, "")}>
          <a href={bookHref(b.id)} draggable={false} className="bk"><span className="bk-cover" data-cover={b.cover}>{view === "grid" && <bdi className="bk-title">{b.title}</bdi>}{b.pinned && <AppIcon n="pin" />}</span>
            <span className="bk-info">{view === "list" && <span className="block truncate text-sm font-semibold text-slate-800"><bdi>{b.title}</bdi></span>}{b.course && b.extra && <small className="nb-badge"><AppIcon n="cap" /> <bdi className="truncate">{shelf.byId.get(b.course.id)?.title ?? b.course.shortname}</bdi></small>}<small>{count(b)}</small>{b.at > 0 && b.notes.length + b.files.length > 0 && <small>{t("books.edited", { date: when.format(b.at) })}</small>}</span></a>
          <button type="button" className="nt-more bk-more" aria-haspopup="menu" aria-label={t("books.menu", { name: b.title })} title={t("books.menu", { name: b.title })} onClick={(e) => setPop({ at: e.currentTarget, items: menu(b), label: t("books.menu", { name: b.title }) })}><AppIcon n="dots" /></button>
        </li>))}</ul>
        : !found.length && !dirs.length && <div className="card rounded-2xl bg-white py-10 text-center"><IconBadge n="notebook" tone="mint" size={56} /><p className="mt-2 text-sm text-slate-600">{t(q.trim() ? "books.nothing" : `books.none.${filter}`)}</p></div>}
      {inside.size > 0 && <Suspense fallback={null}><FolderSummary /></Suspense>}
      {pop && <PopMenu {...pop} onClose={() => setPop(null)} />}
      {ask?.kind === "new" && <NewBook onClose={close} onMade={(id) => { location.hash = bookHref(id); }} />}
      {asked && ask?.kind === "rename" && <RenameBook book={asked} onClose={close} />}{asked && ask?.kind === "look" && <BookLook book={asked} onClose={close} />}{asked && ask?.kind === "link" && <LinkBook book={asked} onClose={close} />}{asked && ask?.kind === "remove" && <RemoveBook book={asked} onDone={() => {}} onClose={close} />}
    </div>
  );
}
