import { CourseNotesStatus } from "../components/NotesFolderStatus";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { Markdown, WikiContext } from "../components/Markdown";
import { Button, Input } from "../components/ui";
import { backlinks, cheatSheet, findByTitle, lineDiff, wikiQuery, type Note } from "../notes/notes";
import { joinBlocks, registerEditor } from "../notes/append";
import { normalize } from "../search/fuzzy";
import { toast } from "../components/fx";
import { go } from "../components/hooks";
import { Syllabus } from "../components/Syllabus";
import { SheetPaper, usePrintSheet } from "../components/SheetPaper";
import { ShareButton } from "../share/ShareButton";
import { SendToNotes } from "../components/SendToNotes";
import { saveNote } from "../notes/save";
import { dropAside, putAside, recoverNotes } from "../notes/rescue";
import { applyEdit, blockEdit, enterEdit, lineEdit, wrapEdit, type Edit } from "../notes/edit";
import { AppIcon, type IconName } from "../components/ui/AppIcons";
const NoteCards = lazy(() => import("../components/NoteCards").then((m) => ({ default: m.NoteCards })));
const ConceptMap = lazy(() => import("../components/ConceptMap").then((m) => ({ default: m.ConceptMap })));
const MyNotes = lazy(() => import("../components/MyNotes").then((m) => ({ default: m.MyNotes })));

const NotionImport = lazy(() => import("../components/NotionImportModal"));
const StudyStudio = lazy(() => import("../components/StudyStudio"));

const uid = () => crypto.randomUUID();
const ago = (t: number, lang: string) => new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(t);

/** Private notebook for one course: Markdown with math and code, [[links]], versions, and a printable formula sheet. */
export function NotesTab({ courseId, courseName, open: openId, compact }: { courseId: string; courseName: string; open?: string; /** Inside the split study screen: one narrow column. */ compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const notes = useLiveQuery(() => db.notes.where("courseId").equals(courseId).filter((n) => !n.deleted).toArray(), [courseId]) ?? [];
  const [sel, setSel] = useState<string | null>(openId ?? null);
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState(() => {
    if (!/[?&]sheet=1/.test(location.hash)) return false;
    history.replaceState(history.state, "", location.hash.replace(/[?&]sheet=1/, "").replace(/^([^?]*)&/, "$1?"));
    return true;
  });
  // A cheat-sheet link while this tab is already open (Ctrl+K): open it in place.
  useEffect(() => {
    const h = () => { if (/[?&]sheet=1/.test(location.hash)) { history.replaceState(history.state, "", location.hash.replace(/[?&]sheet=1/, "").replace(/^([^?]*)&/, "$1?")); setSheet(true); } };
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  const [studio, setStudio] = useState(false);
  const [notion, setNotion] = useState(false);
  useEffect(() => { void recoverNotes().catch(() => 0); }, []);
  const current = notes.find((n) => n.id === sel) ?? null;

  useEffect(() => { if (openId) setSel(openId); }, [openId]);
  useEffect(() => { if (!sel && notes.length) setSel([...notes].sort((a, b) => b.updatedAt - a.updatedAt)[0].id); }, [sel, notes]);

  async function create(title = t("notes.untitled"), body = "") {
    const now = Date.now();
    const n: Note = { id: uid(), courseId, title, body, tags: [], versions: [], createdAt: now, updatedAt: now };
    await db.notes.put(n);
    setSel(n.id);
    return n;
  }
  async function openTitle(title: string) {
    const hit = findByTitle(notes, title);
    if (hit) setSel(hit.id); else await create(title);
  }

  const shown = useMemo(() => {
    const nq = normalize(q);
    return [...notes].filter((n) => !nq || normalize(`${n.title} ${n.tags.join(" ")} ${n.unit ?? ""} ${n.body}`).includes(nq)).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notes, q]);

  const [view, setView] = useState<"notes" | "mine" | "syllabus" | "map">(() => { const v = new URLSearchParams(location.hash.split("?")[1]).get("view"); return v === "syllabus" || v === "mine" || v === "map" ? v : "notes"; });
  if (sheet) return <CheatSheet notes={notes} courseName={courseName} onClose={() => setSheet(false)} />;

  const switcher = (
    <><CourseNotesStatus courseId={courseId} /><div role="tablist" aria-label={t("notes.sections")} className="mb-3 inline-flex rounded-xl bg-slate-100 p-1 text-sm">
      {(["notes", "map", "mine", "syllabus"] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} data-tour={v === "mine" ? "mynotes" : undefined} className={`rounded-lg px-3 py-1 ${view === v ? "bg-white font-semibold shadow-sm" : "text-slate-600"}`}>{v === "notes" ? <><AppIcon n="notebook" /> {t("course.notes")}</> : v === "map" ? <><AppIcon n="map" /> {t("conceptMap.tab")}</> : v === "mine" ? <><AppIcon n="download" /> {t("myNotes.title")}</> : <><AppIcon n="checkCircle" /> {t("syllabus.title")}</>}</button>)}
    </div></>
  );
  if (view === "syllabus") return <div>{switcher}<Syllabus courseId={courseId} /></div>;
  if (view === "map") return (
    <div>{switcher}<Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}>
      <ConceptMap courseId={courseId} notes={notes} onOpen={(id) => { setSel(id); setView("notes"); }} />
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
        onNotes={(id, c) => { setNotion(false); if (c === courseId) setSel(id); else go(`course/${encodeURIComponent(c)}?tab=notes`); }}
        onSheet={(c) => { setNotion(false); if (c === courseId) setSheet(true); else go(`course/${encodeURIComponent(c)}?tab=notes&sheet=1`); }} /></Suspense>}
      {studio && <Suspense fallback={null}><StudyStudio courseId={courseId} courseName={courseName} onClose={() => setStudio(false)} /></Suspense>}
      {switcher}
      <div className={`grid gap-4 ${compact ? "" : "lg:grid-cols-[15rem_1fr]"}`}>
        <aside className="space-y-2" aria-label={t("notes.list")}>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => void create()}><AppIcon n="plus" /> {t("notes.new")}</Button>
            <Button variant="subtle" onClick={() => setSheet(true)} title={t("notes.sheet")}><AppIcon n="printer" /></Button>
            {!compact && <Button variant="subtle" onClick={() => setStudio(true)} title={t("studio.withPdf")} aria-label={t("studio.withPdf")}><AppIcon n="book" /></Button>}
          </div>
          <button type="button" onClick={() => setNotion(true)} className="min-h-9 w-full rounded-lg px-2 text-start text-sm text-brand-700 hover:bg-brand-50"><AppIcon n="download" /> {t("notion.button")}</button>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("notes.search")} aria-label={t("notes.search")} />
          {!notes.length ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">{t("notes.empty")}</p> : (
            <ul className="max-h-[60dvh] space-y-1 overflow-y-auto" style={compact ? { maxHeight: "7.5rem" } : undefined}>
              {shown.map((n) => (
                <li key={n.id}>
                  <button onClick={() => setSel(n.id)} style={{ borderInlineStart: "4px solid var(--course-accent)" }} aria-current={n.id === sel ? "true" : undefined}
                    className={`w-full rounded-xl px-3 py-2 text-start text-sm ${n.id === sel ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                    <div className="truncate font-medium">{n.pinToCheatSheet ? <><AppIcon n="pin" />{" "}</> : ""}{n.title}</div>
                    <div className={`truncate text-[11px] ${n.id === sel ? "text-white/80" : "text-slate-500"}`}>{n.unit ? `${n.unit} · ` : ""}{ago(n.updatedAt, i18n.language)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        {current && !studio ? <Editor key={current.id} note={current} all={notes} onOpen={setSel} compact={compact} /> : <div className="hidden lg:block" />}
      </div>
    </WikiContext.Provider>
  );
}

function Editor({ note, all, onOpen, compact }: { note: Note; all: Note[]; onOpen: (id: string) => void; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const [body, setBody] = useState(note.body);
  const [title, setTitle] = useState(note.title);
  const [mode, setMode] = useState<"split" | "edit" | "preview">(() => (!compact && matchMedia("(min-width: 1024px)").matches ? "split" : "edit"));
  const [cursor, setCursor] = useState(0);
  const [history, setHistory] = useState(false);
  const [cards, setCards] = useState<{ title: string; body: string }[] | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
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
  }, [note.id, titled]);
  const dirty = body !== saved.current || titled(title) !== savedTitle.current;
  const unsaved = useRef(false);
  unsaved.current = dirty;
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
  const query = wikiQuery(body, cursor);
  const suggestions = query === null ? [] : all.filter((n) => n.id !== note.id && normalize(n.title).includes(normalize(query))).slice(0, 6);
  const links = backlinks(all, { id: note.id, title });

  /** Every button goes through the text box itself, so undo works for buttons and typing alike. */
  function edit(make: (s: string, a: number, b: number) => Edit | null) {
    const el = ta.current; if (!el) return false;
    const e = make(el.value, el.selectionStart, el.selectionEnd);
    if (!e) return false;
    applyEdit(el, e); setCursor(e.b);
    return true;
  }
  const stepHistory = (cmd: "undo" | "redo") => { ta.current?.focus(); document.execCommand(cmd); };
  const TOOLS: [string, IconName | null, string, () => void][] = [
    ["undo", "undo", "", () => stepHistory("undo")], ["redo", "redo", "", () => stepHistory("redo")],
    ["heading", null, "H", () => edit((s, a, b) => lineEdit(s, a, b, "h"))], ["bold", null, "B", () => edit((s, a, b) => wrapEdit(s, a, b, "**"))], ["italic", null, "I", () => edit((s, a, b) => wrapEdit(s, a, b, "*"))],
    ["bullets", null, "•", () => edit((s, a, b) => lineEdit(s, a, b, "ul"))], ["numbers", null, "1.", () => edit((s, a, b) => lineEdit(s, a, b, "ol"))], ["quote", null, "❯", () => edit((s, a, b) => lineEdit(s, a, b, "quote"))],
    ["math", null, "∑", () => edit((s, a, b) => wrapEdit(s, a, b, "$"))], ["mathBlock", null, "$$", () => edit((s, a, b) => blockEdit(s, a, b, "$$"))],
    ["code", null, "</>", () => edit((s, a, b) => wrapEdit(s, a, b, "`"))], ["block", null, "{ }", () => edit((s, a, b) => blockEdit(s, a, b, "```"))], ["link", null, "[[ ]]", () => edit((s, a, b) => wrapEdit(s, a, b, "[[", "]]"))],
  ];
  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (suggestions.length && e.key === "Enter") { e.preventDefault(); pick(suggestions[0].title); return; }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (mod && !e.shiftKey && e.code === "KeyB") { e.preventDefault(); edit((s, a, b) => wrapEdit(s, a, b, "**")); }
    else if (mod && !e.shiftKey && e.code === "KeyI") { e.preventDefault(); edit((s, a, b) => wrapEdit(s, a, b, "*")); }
    else if (mod && e.code === "KeyS") { e.preventDefault(); void store(); }
    else if (e.key === "Enter" && !e.shiftKey && !mod && e.currentTarget.selectionStart === e.currentTarget.selectionEnd && edit((s, a) => enterEdit(s, a))) e.preventDefault();
  }
  function pick(title: string) {
    const start = body.slice(0, cursor).lastIndexOf("[[");
    const next = `${body.slice(0, start)}[[${title}]]${body.slice(cursor)}`;
    setBody(next);
    const at = start + title.length + 4;
    requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(at, at); setCursor(at); });
  }
  async function remove() {
    if (unsaved.current) await store();
    await patch({ deleted: true });
    toast(t("notes.deleted"), 8000, { label: t("dnd.undo"), run: () => void db.notes.update(note.id, { deleted: false, updatedAt: Date.now() }) });
  }

  return (
    <section className="min-w-0 space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t("notes.title")} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 text-xl font-bold outline-none focus:ring-2 focus:ring-brand-300" />
        <div role="group" aria-label={t("notes.view")} className="flex rounded-lg ring-1 ring-slate-200">
          {(["edit", "split", "preview"] as const).map((m) => <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`px-2.5 py-1 text-xs ${m === "split" ? "hidden lg:block" : ""} ${mode === m ? "bg-brand-700 text-white" : "bg-white"} first:rounded-s-lg last:rounded-e-lg`}>{t(`notes.mode.${m}`)}</button>)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">{t("notes.unit")}<Input defaultValue={note.unit ?? ""} onBlur={(e) => patch({ unit: e.target.value.trim() || undefined })} className="!w-36 !py-1" /></label>
        <label className="flex items-center gap-1">{t("notes.tags")}<Input defaultValue={note.tags.join(", ")} placeholder={t("notes.tagsHint")} onBlur={(e) => patch({ tags: e.target.value.split(/[,،]/).map((x) => x.trim()).filter(Boolean).slice(0, 10) })} className="!w-40 !py-1" /></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!note.pinToCheatSheet} onChange={(e) => patch({ pinToCheatSheet: e.target.checked })} /><AppIcon n="pin" /> {t("notes.pin")}</label>
      </div>

      <div className={`grid gap-3 ${mode === "split" ? "lg:grid-cols-2" : ""}`}>
        {mode !== "preview" && (
          <div className="relative">
            <div className="sticky top-14 z-10 -mx-1 mb-1 flex gap-1 overflow-x-auto bg-slate-50/95 px-1 py-1 lg:top-0 lg:flex-wrap" role="toolbar" aria-label={t("notes.toolbar")}>
              {TOOLS.map(([k, icon, l, run]) => (
                <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={run} title={t(`notes.tool.${k}`)} aria-label={t(`notes.tool.${k}`)}
                  className={`min-h-10 min-w-10 shrink-0 rounded-lg bg-white px-2 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 lg:min-h-9 lg:min-w-9 ${k === "bold" ? "font-bold" : k === "italic" ? "font-serif italic" : ""}`}>{icon ? <AppIcon n={icon} /> : <bdi dir="ltr">{l}</bdi>}</button>
              ))}
            </div>
            <textarea ref={ta} value={body} dir="auto" spellCheck aria-label={t("notes.body")}
              onChange={(e) => { setBody(e.target.value); setCursor(e.target.selectionStart); }}
              onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
              onKeyDown={onKey} onBlur={() => { if (unsaved.current) void store(); }}
              placeholder={t("notes.placeholder")}
              className="min-h-[50dvh] w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-sm leading-6 outline-none focus:ring-2 focus:ring-brand-300" />
            {query !== null && (
              <ul role="listbox" aria-label={t("notes.linkTo")} className="absolute inset-x-3 bottom-3 z-10 max-h-48 overflow-y-auto rounded-xl bg-white p-1 text-sm shadow-lg ring-1 ring-slate-200">
                {suggestions.map((n) => <li key={n.id}><button type="button" role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); pick(n.title); }} className="w-full rounded-lg px-2 py-1 text-start hover:bg-brand-50"><AppIcon n="file" /> {n.title}</button></li>)}
                {query.trim() && !findByTitle(all, query) && <li><button type="button" onMouseDown={(e) => { e.preventDefault(); pick(query.trim()); }} className="w-full rounded-lg px-2 py-1 text-start text-brand-700 hover:bg-brand-50"><AppIcon n="plus" /> {t("notes.newLink", { title: query.trim() })}</button></li>}
              </ul>
            )}
          </div>
        )}
        {mode !== "edit" && (
          <div className="min-h-[50dvh] rounded-xl border border-slate-200 bg-white p-4" dir="auto">
            {body.trim() ? <Markdown text={body} /> : <p className="text-sm text-slate-400">{t("notes.previewEmpty")}</p>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span role="status">{dirty ? <><AppIcon n="hourglass" /> {t("notes.saving")}</> : <><AppIcon n="check" /> {t("notes.savedAt", { at: ago(note.updatedAt, i18n.language) })}</>}</span>
        <button type="button" onClick={() => setCards([{ title, body }])} className="text-brand-700 hover:underline"><AppIcon n="layers" /> {t("noteCards.open")}</button>
        <button type="button" onClick={() => setHistory((h) => !h)} className="text-brand-700 hover:underline" aria-expanded={history}><AppIcon n="history" /> {t("notes.history", { count: note.versions.length })}</button>
        <CopyForNotion title={title} body={body} className="ms-auto" />
        <SendToNotes title={title} markdown={body} className="text-xs" />
        <button type="button" onClick={remove} className="text-red-700 hover:underline"><AppIcon n="trash" /> {t("notes.delete")}</button>
      </div>
      {history && <History note={note} current={body} onRestore={(b) => setBody(b)} />}
      {cards && <Suspense fallback={null}><NoteCards courseId={note.courseId} notes={cards} onClose={() => setCards(null)} /></Suspense>}

      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <h3 className="text-xs font-semibold text-slate-600"><AppIcon n="reply" /> {t("notes.backlinks")}</h3>
        {links.length ? <ul className="mt-1 flex flex-wrap gap-1.5">{links.map((n) => <li key={n.id}><button onClick={() => onOpen(n.id)} className="rounded-full bg-white px-2.5 py-0.5 text-xs ring-1 ring-slate-200 hover:bg-brand-50"><AppIcon n="file" /> {n.title}</button></li>)}</ul>
          : <p className="mt-1 text-xs text-slate-500">{t("notes.noBacklinks", { title })}</p>}
      </div>
    </section>
  );
}

/** The note as Markdown that pastes well into Notion. */
function CopyForNotion({ title, body, button, className = "" }: { title: string; body: string; button?: boolean; className?: string }) {
  const { t } = useTranslation();
  const copy = async () => { const m = await import("../utils/notionExport"); toast(t(await m.copyForNotion(title, body) ? "notionOut.copied" : "notionOut.copyFailed")); };
  const label = <><AppIcon n="copy" /> {t("notionOut.copy")}</>;
  return button ? <Button variant="subtle" disabled={!body.trim()} onClick={() => void copy()}>{label}</Button>
    : <button type="button" disabled={!body.trim()} onClick={() => void copy()} className={`rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50 disabled:opacity-40 ${className}`}>{label}</button>;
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
        <CopyForNotion button title={t("shareItem.sheetTitle", { course: courseName })} body={groups.flatMap((g) => [...(g.unit ? [`## ${g.unit}`] : []), ...g.notes.map((n) => `### ${n.title}\n\n${n.body}`)]).join("\n\n")} />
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
