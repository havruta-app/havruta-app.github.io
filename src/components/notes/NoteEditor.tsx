import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../../db/db";
import { joinBlocks, registerEditor } from "../../notes/append";
import { diskSoon } from "../../notes/disk";
import { lineDiff, type Note } from "../../notes/notes";
import { dropAside, putAside } from "../../notes/rescue";
import { saveNote } from "../../notes/save";
import { giveFile, linksTo, mdFile, renameLinks, typing } from "../../notes/tree";
import { ShareButton } from "../../share/ShareButton";
import { useNarrow } from "../../workspace/pane";
import { MakeCard } from "../cards/MakeCard";
import { toast } from "../fx";
import { Markdown, WikiContext } from "../Markdown";
import type { NoteText } from "../NoteCards";
import { SendToNotes } from "../SendToNotes";
import { Button, Input } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { CopyForNotion } from "./CopyForNotion";
import { ClashBar, GoneBar, useNoteFile } from "./DiskBar";
import { Linked } from "./Linked";
import { RawEditor } from "./RawEditor";
import { RichEditor, type RichHandle, type WikiOption } from "./RichEditor";
import type { NoteRow } from "./rows";
const NoteCards = lazy(() => import("../NoteCards").then((m) => ({ default: m.NoteCards })));

const ago = (t: number, lang: string) => new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(t);

type Mode = "write" | "raw" | "read";
const MODE = "havruta.notes.mode";

/** The page to write on. Always drawn with `key={note.id}`: each note has its own editor, which saves to its own row only. */
export function NoteEditor({ note, all, options, nameOf, onOpen, onNew, compact, fresh, onSheet, onList, onUnfold, courseName, path }: { /** Notebook and folder, above the name. */ path?: ReactNode; note: Note; all: NoteRow[]; options: WikiOption[]; nameOf: (courseId: string) => string; onOpen: (n: { id: string; courseId: string }) => void; onNew: (title: string) => void; compact?: boolean; /** Just made: the name comes first. */ fresh?: boolean; onSheet: () => void; onList: () => void; /** Set when the list is folded away. */ onUnfold?: () => void; courseName: string }) {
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
  const file = useNoteFile(note.id, note.body);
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

  /** The card's note is saved first, as it is on the screen: the window that opens never sees, or saves, an older text. */
  const toCard = (x: string) => { if (unsaved.current) void store(); setCard(x); };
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
    <section className="note min-w-0 space-y-3" data-editor={note.id} aria-label={title}>
      {path}
      <div className="flex flex-wrap items-center gap-2">
        {!compact && <button type="button" onClick={onList} className="act lg:hidden"><AppIcon n="prev" /> {t("notes.toList")}</button>}
        {!compact && onUnfold && <button type="button" onClick={onUnfold} aria-label={t("notes.showList")} title={t("notes.showList")} className="hidden min-h-9 min-w-9 rounded-lg text-slate-500 hover:bg-slate-100 lg:block"><AppIcon n="panel" /></button>}
        <input value={title} dir="auto" autoFocus={fresh} onFocus={(e) => { nameAt.current = titled(title); if (fresh && title === t("notes.untitled")) e.target.select(); }} onChange={(e) => setTitle(e.target.value)} onBlur={() => void named()} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); page.current?.focus(); } }} aria-label={t("notes.title")} className="note-title min-w-0 flex-1 rounded-lg bg-transparent px-1 text-xl font-bold outline-none focus:ring-2 focus:ring-brand-300" />
        <div role="group" data-modes aria-label={t("notes.view")} className="flex overflow-hidden rounded-lg ring-1 ring-slate-200">
          {(["write", "read", "raw"] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} title={m === "raw" ? t("notes.mode.rawHint") : undefined} className={`px-2.5 py-1 text-xs ${mode === m ? "bg-brand-700 text-white" : "bg-white"}`}>{t(`notes.mode.${m}`)}</button>)}
        </div>
      </div>
      <p role="status" className="text-xs text-slate-500">{dirty ? <><AppIcon n="hourglass" /> {t("notes.saving")}</> : <><AppIcon n="check" /> <span data-sync={file.name ? "disk" : file.cloud ? "cloud" : "device"}>{file.name ? t("disk.savedBoth", { at: when, name: file.name }) : file.cloud ? t("books.savedCloud", { at: when }) : t("notes.savedAt", { at: when })}</span></>}</p>
      {file.off && <GoneBar id={note.id} />}
      {file.clash && <ClashBar id={note.id} path={file.path} cloud={file.clash === "cloud"} />}

      {mode === "write" ? <RichEditor ref={page} value={body} onChange={setBody} options={options} onNew={onNew} onWiki={openTitle ?? (() => {})} onCard={toCard} dir={i18n.dir() as "rtl" | "ltr"} label={t("notes.body")} placeholder={t("notes.writeHere")} />
        : mode === "read" ? <div className="note-page note-read">{body.trim() ? text : <p className="text-sm text-slate-400">{t("notes.previewEmpty")}</p>}</div> : (
          <div className={`grid gap-3 ${!compact && !tight ? "lg:grid-cols-2" : ""}`}>
            <RawEditor value={body} onChange={setBody} options={options} onNew={onNew} onCard={(x) => x && toCard(x)} onSave={() => void store()} onLeave={() => { if (unsaved.current) void store(); }} />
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

