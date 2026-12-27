import { useInUse, useNarrow, usePane } from "../workspace/pane";
import { CourseNotesStatus } from "../components/NotesFolderStatus";
import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { Markdown, WikiContext } from "../components/Markdown";
import { Button, Input } from "../components/ui";
import { cheatSheet, lineDiff, type Note } from "../notes/notes";
import { createNote, GENERAL, giveFile, linksTo, mdFile, noteHref, openFiles, renameLinks, resolveLink, typing, addFolder } from "../notes/tree";
import { diskSoon } from "../notes/disk";
import { courseName as nameOfCourse } from "../courses/prefs";
import { NoteTree, type NoteRow } from "../components/notes/NoteTree";
import { ClashBar, DiskBar, useDiskWatch, useNoteFile } from "../components/notes/DiskBar";
import { Linked } from "../components/notes/Linked";
import { RawEditor } from "../components/notes/RawEditor";
import { RichEditor, type RichHandle, type WikiOption } from "../components/notes/RichEditor";
import { MakeCard } from "../components/cards/MakeCard";
import type { NoteText } from "../components/NoteCards";
import { joinBlocks, registerEditor } from "../notes/append";
import { toast } from "../components/fx";
import { go } from "../components/hooks";
import { Syllabus } from "../components/Syllabus";
import { SheetPaper, usePrintSheet } from "../components/SheetPaper";
import { ShareButton } from "../share/ShareButton";
import { SendToNotes } from "../components/SendToNotes";
import { saveNote } from "../notes/save";
import { dropAside, putAside, recoverNotes } from "../notes/rescue";
import { AppIcon } from "../components/ui/AppIcons";
const NoteCards = lazy(() => import("../components/NoteCards").then((m) => ({ default: m.NoteCards })));
const ConceptMap = lazy(() => import("../components/ConceptMap").then((m) => ({ default: m.ConceptMap })));
const MyNotes = lazy(() => import("../components/MyNotes").then((m) => ({ default: m.MyNotes })));

const NotionImport = lazy(() => import("../components/NotionImportModal"));
const StudyStudio = lazy(() => import("../components/StudyStudio"));

const ago = (t: number, lang: string) => new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(t);

/** Private notebook for one course, or for the notes of none (GENERAL): files and folders, a page to write on, [[links]] across courses, versions, and a printable formula sheet. */
export function NotesTab({ courseId, courseName, open: openId, compact }: { courseId: string; courseName: string; open?: string; /** Inside the split study screen: one narrow column. */ compact?: boolean }) {
  const { t } = useTranslation();
  const notes = useLiveQuery(() => db.notes.where("courseId").equals(courseId).filter((n) => !n.deleted).toArray(), [courseId]) ?? [];
  const slim = useLiveQuery(async () => { const out: NoteRow[] = []; await db.notes.each((n) => { if (!n.deleted) out.push({ id: n.id, courseId: n.courseId, title: n.title, body: n.body, folder: n.folder, unit: n.unit, tags: n.tags, updatedAt: n.updatedAt, pinToCheatSheet: n.pinToCheatSheet }); }); return out; }, []) ?? [];
  const names = useLiveQuery(async () => new Map((await db.courses.toArray()).map((c) => [c.id, nameOfCourse(c)])), []);
  const nameOf = (id: string) => (id === GENERAL ? t("notes.general") : names?.get(id) ?? "");
  useDiskWatch();
  const pane = usePane();
  const [sel, setSel] = useState<string | null>(openId ?? null);
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState(() => /[?&]sheet=1/.test(pane.hash()));
  // A cheat-sheet link, also while this tab is already open (Ctrl+K): open it once, then drop it from the address.
  // Not while drawing: a new address redraws the pane, and the request would be lost.
  useEffect(() => {
    const h = () => { if (/[?&]sheet=1/.test(pane.hash())) { pane.replace(pane.hash().replace(/[?&]sheet=1/, "").replace(/^([^?]*)&/, "$1?")); setSheet(true); } };
    h();
    const off = pane.listen(h);
    return () => off();
  }, []);
  const [studio, setStudio] = useState(false);
  const [notion, setNotion] = useState(false);
  useEffect(() => { void recoverNotes().catch(() => 0); }, []);
  const current = notes.find((n) => n.id === sel) ?? null;

  useEffect(() => { if (openId) { setSel(openId); setReading(true); } }, [openId]);
  // Phones show one thing at a time: the list, or the note with a way back (the phone's own back button too).
  const [opened, setReading] = useState(!!openId);
  const reading = opened && !!current; // a deleted note, or a link to one, falls back to the list
  const [foldedPref, setFolded] = useState(() => localStorage.getItem("havruta.notes.list") === "0");
  const folded = foldedPref && !!current; // the button that brings the list back sits in the note
  const fold = (x: boolean) => { setFolded(x); localStorage.setItem("havruta.notes.list", x ? "0" : "1"); };
  const [pinOnly, setPinned] = useState(false);
  const pinned = pinOnly && notes.some((n) => n.pinToCheatSheet);
  const inUse = useRef(true); inUse.current = useInUse(); // Back in the other pane leaves this one alone
  const inNote = () => !!(history.state as { note?: boolean } | null)?.note;
  const leaving = useRef(false);
  const show = (id: string) => {
    setSel(id);
    if (reading || compact) return;
    setReading(true);
    if (!matchMedia("(min-width: 1024px)").matches && !inNote()) history.pushState({ note: true }, "");
  };
  const toList = () => { if (leaving.current) return; if (inNote()) { leaving.current = true; history.back(); } else setReading(false); };
  const sheetOpen = useRef(false); sheetOpen.current = sheet;
  useEffect(() => {
    if (compact) return;
    if (inNote()) history.replaceState({ ...(history.state as object), note: undefined }, ""); // left from before a refresh or another tab
    const h = () => {
      leaving.current = false;
      if (inNote() || !inUse.current) return;
      if (sheetOpen.current) { setSheet(false); history.pushState({ note: true }, ""); } // back from the sheet returns to the note
      else setReading(false);
    };
    addEventListener("popstate", h);
    return () => removeEventListener("popstate", h);
  }, [compact]);
  useEffect(() => { if (!sel && notes.length) setSel([...notes].sort((a, b) => b.updatedAt - a.updatedAt)[0].id); }, [sel, notes]);

  const [fresh, setFresh] = useState("");
  async function create(title = t("notes.untitled"), body = "", folder?: string) {
    // Leave the note that is open before anything is written: what is typed right after the click belongs to the new one.
    const id = crypto.randomUUID(), before = sel;
    setPinned(false); setQ(""); setFresh(id); show(id);
    try { return await createNote({ id, courseId, title, body, folder }); } catch (e) { setSel(before); throw e; }
  }
  const openNote = (n: { id: string; courseId: string }) => { if (n.courseId === courseId) show(n.id); else go(noteHref(n).slice(2)); };
  async function openTitle(title: string) {
    const hit = resolveLink(slim, courseId, title);
    if (hit) openNote(hit); else await create(title);
  }
  /** A link to a note that isn't there yet makes it, without leaving this one. */
  const newLinked = (title: string) => { if (!resolveLink(slim, courseId, title)) void createNote({ courseId, title }).then(() => toast(t("notes.linkedMade", { title }))); };
  const options = useMemo(() => {
    const seen = new Set<string>(); // the same name in two courses: only the one the link would open
    return [...slim].filter((n) => n.id !== sel).sort((a, b) => Number(b.courseId === courseId) - Number(a.courseId === courseId) || b.updatedAt - a.updatedAt)
      .filter((n) => { const k = n.title.trim().toLowerCase(); return resolveLink(slim, courseId, n.title)?.id === n.id && !/[[\]\n]/.test(n.title) && n.title.trim().length <= 80 && !seen.has(k) && !!seen.add(k); })
      .map((n) => ({ id: n.id, title: n.title, where: n.courseId === courseId ? undefined : nameOf(n.courseId) }));
  }, [slim, sel, courseId, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const picker = useRef<HTMLInputElement>(null);
  async function openFrom(files: FileList | File[]) {
    const { made, bad } = await openFiles([...files], courseId);
    if (made.length) show(made[0].id);
    if (bad.length) toast(t("notes.fileBad", { names: bad.slice(0, 3).join(", ") }), 6000); else if (made.length) toast(t("notes.fileOpened", { count: made.length }));
  }
  const [naming, setNaming] = useState(false);

  const [view, setView] = useState<"notes" | "mine" | "syllabus" | "map">(() => { const v = new URLSearchParams(pane.hash().split("?")[1]).get("view"); return v === "syllabus" || v === "mine" || v === "map" ? v : "notes"; });
  if (sheet) return <CheatSheet notes={notes} courseName={courseName} onClose={() => setSheet(false)} />;

  const switcher = (
    <><CourseNotesStatus courseId={courseId} /><div role="tablist" aria-label={t("notes.sections")} className="mb-3 inline-flex rounded-xl bg-slate-100 p-1 text-sm">
      {(["notes", "map", "mine", "syllabus"] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} data-tour={v === "mine" ? "mynotes" : undefined} className={`rounded-lg px-3 py-1 ${view === v ? "bg-white font-semibold shadow-sm" : "text-slate-600"}`}>{v === "notes" ? <><AppIcon n="notebook" /> {t("course.notes")}</> : v === "map" ? <><AppIcon n="map" /> {t("conceptMap.tab")}</> : v === "mine" ? <><AppIcon n="download" /> {t("myNotes.title")}</> : <><AppIcon n="checkCircle" /> {t("syllabus.title")}</>}</button>)}
    </div></>
  );
  if (view === "syllabus") return <div>{switcher}<Syllabus courseId={courseId} /></div>;
  if (view === "map") return (
    <div>{switcher}<Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
      <ConceptMap courseId={courseId} notes={notes} onOpen={(id) => { show(id); setView("notes"); }} />
    </Suspense></div>
  );
  if (view === "mine") return (
    <div>{switcher}<Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
      <MyNotes courseId={courseId} onToNote={async (title, body) => { await create(title, body); setView("notes"); toast(t("myNotes.noteMade")); }} />
    </Suspense></div>
  );

  return (
    <WikiContext.Provider value={(title) => void openTitle(title)}>
      {notion && <Suspense fallback={null}><NotionImport courseId={courseId} onClose={() => setNotion(false)}
        onNotes={(id, c) => { setNotion(false); if (c === courseId) show(id); else go(`course/${encodeURIComponent(c)}?tab=notes`); }}
        onSheet={(c) => { setNotion(false); if (c === courseId) setSheet(true); else go(`course/${encodeURIComponent(c)}?tab=notes&sheet=1`); }} /></Suspense>}
      {studio && <Suspense fallback={null}><StudyStudio courseId={courseId} courseName={courseName} onClose={() => setStudio(false)} /></Suspense>}
      {courseId !== GENERAL && <div className={reading && !compact ? "hidden lg:block" : ""}>{switcher}</div>}
      <div data-notebook onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void openFrom(e.dataTransfer.files); } }} className={`grid gap-4 ${compact || folded ? "" : "lg:grid-cols-[17rem_1fr]"}`}>
        <aside className={`space-y-2 ${compact ? "" : folded ? (reading ? "hidden" : "lg:hidden") : reading ? "hidden lg:block" : ""}`} aria-label={t("notes.list")}>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => void create()}><AppIcon n="plus" /> {t("notes.new")}</Button>
            {!compact && <Button variant="subtle" onClick={() => setNaming(true)} title={t("notes.newFolder")} aria-label={t("notes.newFolder")}><AppIcon n="folder" /></Button>}
            <Button variant="subtle" onClick={() => setSheet(true)} title={t("notes.sheet")}><AppIcon n="printer" /></Button>
            {!compact && courseId !== GENERAL && <Button variant="subtle" onClick={() => setStudio(true)} title={t("studio.withPdf")} aria-label={t("studio.withPdf")}><AppIcon n="book" /></Button>}
          </div>
          {naming && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const x = String(new FormData(e.currentTarget).get("name") ?? "").trim(); if (x) void addFolder(courseId, x.replace(/\//g, "-")); setNaming(false); }}><Input autoFocus name="name" dir="auto" maxLength={60} aria-label={t("notes.folderName")} placeholder={t("notes.folderName")} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setNaming(false); } }} /><Button type="submit" variant="subtle" aria-label={t("notes.createFolder")} title={t("notes.createFolder")}><AppIcon n="check" /></Button></form>}
          <div className="nt-tools flex items-center gap-1">
            <button type="button" onClick={() => picker.current?.click()} className="act flex-1 text-start"><AppIcon n="file" /> {t("notes.openFile")}</button>
            <input ref={picker} type="file" multiple accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden" aria-label={t("notes.openFile")} onChange={(e) => { if (e.target.files?.length) void openFrom(e.target.files); e.target.value = ""; }} />
            <button type="button" onClick={() => setNotion(true)} className="act flex-1 text-start"><AppIcon n="download" /> {t("notion.button")}</button>
            {!compact && <button type="button" onClick={() => fold(true)} aria-label={t("notes.hideList")} title={t("notes.hideList")} className="hidden min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100 lg:block"><AppIcon n="panel" /></button>}
          </div>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("notes.search")} aria-label={t("notes.search")} />
          {notes.some((n) => n.pinToCheatSheet) && <button type="button" aria-pressed={pinned} onClick={() => setPinned(!pinOnly)} className={`min-h-9 rounded-full px-3 text-xs ring-1 ${pinned ? "bg-brand-700 text-white ring-brand-700" : "bg-white ring-slate-200"}`}><AppIcon n="pin" /> {t("notes.pinnedOnly")}</button>}
          <div className={compact ? "nt-short" : "nt-scroll"}><NoteTree courseId={courseId} all={slim} sel={sel} q={q} pinned={pinned} onShow={show} onCreate={(f) => void create(undefined, "", f)} compact={compact} /></div>
          {!compact && <DiskBar />}
        </aside>
        {current && !studio ? <div className={`min-w-0 ${reading || compact ? "" : "hidden lg:block"}`}><Editor key={current.id} note={current} all={slim} options={options} nameOf={nameOf} fresh={fresh === current.id} onNew={newLinked} onOpen={openNote} compact={compact} onSheet={() => setSheet(true)} courseName={courseName} onList={toList} onUnfold={folded ? () => fold(false) : undefined} /></div> : <div className="hidden lg:block" />}
      </div>
    </WikiContext.Provider>
  );
}

type Mode = "write" | "raw" | "read";
const MODE = "havruta.notes.mode";

function Editor({ note, all, options, nameOf, onOpen, onNew, compact, fresh, onSheet, onList, onUnfold, courseName }: { note: Note; all: NoteRow[]; options: WikiOption[]; nameOf: (courseId: string) => string; onOpen: (n: { id: string; courseId: string }) => void; onNew: (title: string) => void; compact?: boolean; /** Just made: the name comes first. */ fresh?: boolean; onSheet: () => void; onList: () => void; /** Set when the list is folded away. */ onUnfold?: () => void; courseName: string }) {
  const { t, i18n } = useTranslation();
  const openTitle = useContext(WikiContext);
  const [body, setBody] = useState(note.body);
  const [title, setTitle] = useState(note.title);
  const tight = useNarrow(1024);
  const [mode, setModeNow] = useState<Mode>(() => { const m = localStorage.getItem(MODE); return m === "raw" ? "raw" : "write"; });
  const setMode = (m: Mode) => { setModeNow(m); if (m !== "read") try { localStorage.setItem(MODE, m); } catch { /* not remembered */ } };
  const [history, setHistory] = useState(false);
  const [cards, setCards] = useState<NoteText[] | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const page = useRef<RichHandle>(null), nameAt = useRef(note.title);
  const file = useNoteFile(note.id);
  const saved = useRef(note.body), savedTitle = useRef(note.title);

  // Debounced save; a version of the previous text is kept when the change is real. Leaving the editor saves at once.
  const live = useRef({ body, title });
  live.current = { body, title };
  const titled = useCallback((x: string) => x.trim() || t("notes.untitled"), [t]);
  const store = useCallback(async () => {
    const { body, title } = live.current, base = saved.current;
    const now = await saveNote(note.id, { title: titled(title), body, base, baseTitle: savedTitle.current });
    if (titled(title) !== savedTitle.current) savedTitle.current = titled(title);
    if (body !== base && now !== null) saved.current = body;
    dropAside(note.id);
    if (live.current.body === body) typing.delete(note.id);
    if (now !== null || base === body) diskSoon(note.id);
  }, [note.id, titled]);
  const dirty = body !== saved.current || titled(title) !== savedTitle.current;
  const unsaved = useRef(false);
  unsaved.current = dirty;
  if (dirty) typing.add(note.id); else typing.delete(note.id);
  useEffect(() => () => { typing.delete(note.id); }, [note.id]);
  useEffect(() => {
    if (!dirty) return;
    const h = setTimeout(() => void store(), 700);
    return () => clearTimeout(h);
  }, [body, title, dirty, store]);
  useEffect(() => () => { if (unsaved.current) void store(); }, [store]);
  // Closing the tab, refreshing, or switching apps on a phone: save now, not in a moment.
  useEffect(() => {
    const now = () => { if (unsaved.current && (document.visibilityState === "hidden" || !document.hasFocus())) void store(); };
    const leave = () => { if (!unsaved.current) return; putAside({ id: note.id, ...live.current, at: Date.now() }); void store(); };
    document.addEventListener("visibilitychange", now); addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", now); removeEventListener("pagehide", leave); };
  }, [store, note.id]);
  // Changed somewhere else (the split study screen, another tab) while nothing is being typed here: show the new text.
  useEffect(() => {
    if (unsaved.current) return;
    if (note.body !== live.current.body) { saved.current = note.body; setBody(note.body); }
    if (note.title !== titled(live.current.title)) setTitle(note.title);
    savedTitle.current = note.title;
  }, [note.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quotes from the split study screen land in the text being edited, not in the saved copy behind it.
  useEffect(() => registerEditor(note.courseId, (add) => { live.current.body = joinBlocks(live.current.body, add); setBody(live.current.body); unsaved.current = true; }), [note.courseId, note.id]);

  const patch = (p: Partial<Note>) => db.notes.update(note.id, { ...p, updatedAt: Date.now() });
  const links = linksTo(all, { id: note.id, title: titled(title), courseId: note.courseId });
  /** The name is done: links to the old one follow. */
  async function named() {
    const from = nameAt.current, to = titled(title); if (from === to) return;
    nameAt.current = to; await store();
    const n = await renameLinks(note.id, from, to); if (n) toast(t("notes.linksFollowed", { count: n }));
  }
  /** Straight to the printed sheet, with this note on it. */
  async function toSheet() { await store(); if (!note.pinToCheatSheet) { await patch({ pinToCheatSheet: true }); toast(t("notes.pinnedNow")); } onSheet(); }
  async function remove() {
    if (unsaved.current) await store();
    onList();
    await patch({ deleted: true });
    toast(t("notes.deleted"), 8000, { label: t("dnd.undo"), run: () => void db.notes.update(note.id, { deleted: false, updatedAt: Date.now() }) });
  }

  const save = async () => { const r = await giveFile(titled(title), body); if (r === "saved") toast(t("notes.fileSaved")); };
  const when = ago(note.updatedAt, i18n.language), text = <Markdown text={body} />;

  return (
    <section className="note min-w-0 space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2">
        {!compact && <button type="button" onClick={onList} className="act lg:hidden"><AppIcon n="prev" /> {t("notes.toList")}</button>}
        {!compact && onUnfold && <button type="button" onClick={onUnfold} aria-label={t("notes.showList")} title={t("notes.showList")} className="hidden min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100 lg:block"><AppIcon n="panel" /></button>}
        <input value={title} dir="auto" autoFocus={fresh} onFocus={(e) => { nameAt.current = titled(title); if (fresh && title === t("notes.untitled")) e.target.select(); }} onChange={(e) => setTitle(e.target.value)} onBlur={() => void named()} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); page.current?.focus(); } }} aria-label={t("notes.title")} className="note-title min-w-0 flex-1 rounded-lg bg-transparent px-1 text-xl font-bold outline-none focus:ring-2 focus:ring-brand-300" />
        <div role="group" aria-label={t("notes.view")} className="flex overflow-hidden rounded-lg ring-1 ring-slate-200">
          {(["write", "read", "raw"] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} title={m === "raw" ? t("notes.mode.rawHint") : undefined} className={`px-2.5 py-1 text-xs ${mode === m ? "bg-brand-700 text-white" : "bg-white"}`}>{t(`notes.mode.${m}`)}</button>)}
        </div>
      </div>
      <p role="status" className="text-xs text-slate-500">{dirty ? <><AppIcon n="hourglass" /> {t("notes.saving")}</> : <><AppIcon n="check" /> {file.name ? t("disk.savedBoth", { at: when, name: file.name }) : t("notes.savedAt", { at: when })}</>}</p>
      {file.clash && <ClashBar id={note.id} path={file.path} />}

      {mode === "write" ? <RichEditor ref={page} value={body} onChange={setBody} options={options} onNew={onNew} onWiki={openTitle ?? (() => {})} onCard={setCard} dir={i18n.dir() as "rtl" | "ltr"} label={t("notes.body")} placeholder={t("notes.writeHere")} />
        : mode === "read" ? <div className="note-page note-read">{body.trim() ? text : <p className="text-sm text-slate-400">{t("notes.previewEmpty")}</p>}</div> : (
          <div className={`grid gap-3 ${!compact && !tight ? "lg:grid-cols-2" : ""}`}>
            <RawEditor value={body} onChange={setBody} options={options} onNew={onNew} onCard={(x) => x && setCard(x)} onSave={() => void store()} onLeave={() => { if (unsaved.current) void store(); }} />
            {!compact && !tight && <div className="min-h-[50dvh] rounded-xl border border-slate-200 bg-white p-4" dir="auto">{body.trim() ? text : <p className="text-sm text-slate-400">{t("notes.previewEmpty")}</p>}</div>}
          </div>
        )}

      {/* What a summary is for: the exam. */}
      <div role="group" aria-label={t("notes.examTools")} className="flex flex-wrap items-center gap-2">
        <Button variant="subtle" disabled={!body.trim()} onClick={() => void toSheet()}><AppIcon n="printer" /> {t("notes.sheetShort")}</Button>
        <Button variant="subtle" disabled={!body.trim()} onClick={() => setCards([{ id: note.id, title, body }])}><AppIcon n="layers" /> {t("noteCards.open")}</Button>
        <CopyForNotion title={title} body={body} />
        <ShareButton disabled={!body.trim()} label={t("notes.share")} build={() => ({ v: 1, t: "cheatsheet", title, course: courseName || undefined, cols: 2, pt: 9, dir: i18n.dir() as "rtl" | "ltr", titles: true, groups: [{ unit: note.unit ?? "", notes: [{ title, body }] }] })} />
        <Button variant="subtle" onClick={() => void save()}><AppIcon n={mdFile("x", "").share ? "upload" : "download"} /> {t(mdFile("x", "").share ? "notes.shareMd" : "notes.saveMd")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">{t("notes.unit")}<Input defaultValue={note.unit ?? ""} onBlur={(e) => patch({ unit: e.target.value.trim() || undefined })} className="!w-36 !py-1" /></label>
        <label className="flex items-center gap-1">{t("notes.tags")}<Input defaultValue={note.tags.join(", ")} placeholder={t("notes.tagsHint")} onBlur={(e) => patch({ tags: e.target.value.split(/[,،]/).map((x) => x.trim()).filter(Boolean).slice(0, 10) })} className="!w-40 !py-1" /></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!note.pinToCheatSheet} onChange={(e) => patch({ pinToCheatSheet: e.target.checked })} /><AppIcon n="pin" /> {t("notes.pin")}</label>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <button type="button" onClick={() => setHistory((h) => !h)} className="act" aria-expanded={history}><AppIcon n="history" /> {t("notes.history", { count: note.versions.length })}</button>
        <SendToNotes title={title} markdown={body} className="ms-auto text-xs" />
        <button type="button" onClick={remove} className="act text-red-700"><AppIcon n="trash" /> {t("notes.delete")}</button>
      </div>
      {history && <History note={note} current={body} onRestore={(b) => setBody(b)} />}
      {cards && <Suspense fallback={null}><NoteCards courseId={note.courseId} notes={cards} onClose={() => setCards(null)} /></Suspense>}
      {card !== null && <MakeCard courseId={note.courseId} text={card} source={title} sourceNoteId={note.id} tags={note.unit ? [note.unit] : []} onClose={() => setCard(null)} />}
      <Linked id={note.id} title={title} links={links} nameOf={(c) => (c === note.courseId ? "" : nameOf(c))} onOpen={onOpen} />
    </section>
  );
}

/** The note as Markdown that pastes well into Notion. */
function CopyForNotion({ title, body }: { title: string; body: string }) {
  const { t } = useTranslation();
  const copy = async () => { const m = await import("../utils/notionExport"); toast(t(await m.copyForNotion(title, body) ? "notionOut.copied" : "notionOut.copyFailed")); };
  return <Button variant="subtle" disabled={!body.trim()} onClick={() => void copy()}><AppIcon n="copy" /> {t("notionOut.copy")}</Button>;
}

function History({ note, current, onRestore }: { note: Note; current: string; onRestore: (body: string) => void }) {
  const { t, i18n } = useTranslation();
  const [i, setI] = useState(note.versions.length - 1);
  if (!note.versions.length) return <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">{t("notes.noHistory")}</p>;
  const v = note.versions[Math.max(0, i)];
  const diff = lineDiff(v.body, current);
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={i} onChange={(e) => setI(Number(e.target.value))} aria-label={t("notes.version")} className="rounded-md border border-slate-300 bg-white px-1.5 py-1">
          {note.versions.map((x, k) => <option key={k} value={k}>{ago(x.at, i18n.language)}</option>)}
        </select>
        <span className="text-slate-500">{t("notes.diffHint")}</span>
        <Button variant="subtle" className="ms-auto !py-1 text-xs" onClick={() => { onRestore(v.body); toast(t("notes.restored")); }}><AppIcon n="undo" /> {t("notes.restore")}</Button>
      </div>
      <pre dir="auto" className="max-h-72 overflow-auto rounded-lg bg-white p-2 font-mono text-xs leading-5">
        {diff.map((d, k) => <div key={k} className={d.kind === "add" ? "bg-emerald-50 text-emerald-900" : d.kind === "del" ? "bg-red-50 text-red-900 line-through" : "text-slate-600"}><span aria-hidden className="select-none">{d.kind === "add" ? "+ " : d.kind === "del" ? "− " : "  "}</span><span className="sr-only">{d.kind === "add" ? t("notes.added") : d.kind === "del" ? t("notes.removed") : ""}</span>{d.text || " "}</div>)}
      </pre>
    </div>
  );
}

/** A dense A4 sheet of pinned notes, set up and previewed here, printed with the browser. */
function CheatSheet({ notes, courseName, onClose }: { notes: Note[]; courseName: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const last = useMemo(() => { try { return JSON.parse(localStorage.getItem("havruta.sheet") ?? "{}") as { cols?: number; pt?: number; margin?: number; dir?: string; titles?: boolean }; } catch { return {}; } }, []);
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && v >= lo && v <= hi ? v : d);
  const [cols, setCols] = useState(() => num(last.cols, 2, 4, 3));
  const [pt, setPt] = useState(() => num(last.pt, 7, 11, 8));
  const [margin, setMargin] = useState(() => num(last.margin, 4, 20, 8));
  const [dir, setDir] = useState<"rtl" | "ltr">(last.dir === "rtl" || last.dir === "ltr" ? last.dir : i18n.dir() as "rtl" | "ltr");
  const [unit, setUnit] = useState("");
  const [titles, setTitles] = useState(last.titles !== false);
  useEffect(() => { try { localStorage.setItem("havruta.sheet", JSON.stringify({ cols, pt, margin, dir, titles })); } catch { /* not remembered */ } }, [cols, pt, margin, dir, titles]);
  const units = [...new Set(notes.filter((n) => n.pinToCheatSheet && n.unit).map((n) => n.unit!))];
  const groups = cheatSheet(notes, unit || undefined);

  usePrintSheet(margin);

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-lg font-bold"><AppIcon n="printer" /> {t("notes.sheet")}</h2>
        <Button variant="subtle" onClick={onClose}>{t("notes.backToNotes")}</Button>
        <Button onClick={() => window.print()} disabled={!groups.length}><AppIcon n="printer" /> {t("notes.printSheet")}</Button>
        <CopyForNotion title={t("shareItem.sheetTitle", { course: courseName })} body={groups.flatMap((g) => [...(g.unit ? [`## ${g.unit}`] : []), ...g.notes.map((n) => `### ${n.title}\n\n${n.body}`)]).join("\n\n")} />
        <ShareButton disabled={!groups.length} build={() => ({ v: 1, t: "cheatsheet", title: t("shareItem.sheetTitle", { course: courseName }), course: courseName || undefined,
          cols: cols as 2 | 3 | 4, pt, dir, titles, groups: groups.map((g) => ({ unit: g.unit, notes: g.notes.map((n) => ({ title: n.title, body: n.body })) })) })} />
      </div>
      <div className="no-print flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 text-xs">
        <label className="flex items-center gap-1">{t("notes.columns")}
          {[2, 3, 4].map((c) => <button key={c} type="button" onClick={() => setCols(c)} aria-pressed={cols === c} className={`rounded-md px-2 py-0.5 ${cols === c ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>{c}</button>)}
        </label>
        <label className="flex items-center gap-1">{t("notes.fontSize")}<input type="range" min={7} max={11} step={0.5} value={pt} onChange={(e) => setPt(Number(e.target.value))} /> <span className="tabular-nums">{pt}pt</span></label>
        <label className="flex items-center gap-1">{t("notes.margins")}<input type="range" min={4} max={20} value={margin} onChange={(e) => setMargin(Number(e.target.value))} /> <span className="tabular-nums">{margin}mm</span></label>
        <label className="flex items-center gap-1">{t("notes.direction")}
          <select value={dir} onChange={(e) => setDir(e.target.value as "rtl" | "ltr")} className="rounded-md border border-slate-300 bg-white px-1 py-0.5"><option value="rtl">{t("notes.rtl")}</option><option value="ltr">{t("notes.ltr")}</option></select>
        </label>
        {units.length > 0 && <label className="flex items-center gap-1">{t("notes.unit")}
          <select value={unit} onChange={(e) => setUnit(e.target.value)} className="rounded-md border border-slate-300 bg-white px-1 py-0.5"><option value="">{t("notes.allUnits")}</option>{units.map((u) => <option key={u}>{u}</option>)}</select>
        </label>}
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={titles} onChange={(e) => setTitles(e.target.checked)} />{t("notes.showTitles")}</label>
      </div>
      {!groups.length ? <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{t("notes.sheetEmpty")}</p> : (
        <SheetPaper title={courseName} groups={groups} cols={cols} pt={pt} margin={margin} dir={dir} titles={titles} />
      )}
    </div>
  );
}
