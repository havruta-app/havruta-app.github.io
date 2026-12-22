/** Bringing a Notion export into the notebook: drop the file, choose pages and a course, then make a formula sheet or cards from them. */
import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import type { Note } from "../notes/notes";
import { MAX_NOTE, NotionError, readExport, toNotes, type NotionExport, type NotionPage } from "../notes/notionImport";
import { Alert, Button, Field } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import { CourseSelect } from "./CourseSelect";
import { Modal } from "./Modal";
import { ShowMore, usePaged } from "./ShowMore";
import { toast } from "./fx";
const NoteCards = lazy(() => import("./NoteCards").then((m) => ({ default: m.NoteCards })));

const NONE: NotionPage[] = [];

export default function NotionImportModal({ courseId, onClose, onNotes, onSheet }: { courseId: string; onClose: () => void; /** Show one of the new notes (in this course only). */ onNotes: (id: string, courseId: string) => void; onSheet: (courseId: string) => void }) {
  const { t } = useTranslation();
  const [course, setCourse] = useState(courseId);
  const [found, setFound] = useState<NotionExport | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState("");
  const [made, setMade] = useState<Note[] | null>(null);
  const [cards, setCards] = useState(false);
  const added = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const pages = found?.pages ?? NONE;
  const chosen = useMemo(() => pages.filter((p) => !skip.has(p.path)), [pages, skip]);
  const list = usePaged(pages, 60, pages.length);

  async function read(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true); setErr("");
    try {
      const r = await readExport(files.map((f) => ({ name: f.name, size: f.size, bytes: async () => new Uint8Array(await f.arrayBuffer()) })));
      setFound(r);
      setSkip(new Set(r.pages.filter((p) => !p.body).map((p) => p.path))); // an empty page is there, just not ticked
    } catch (e) { setErr(t(`notion.err.${e instanceof NotionError ? e.code : "bad"}`)); }
    finally { setBusy(false); }
  }

  async function save() {
    if (!course || !chosen.length || busy) return;
    setBusy(true); setErr("");
    try {
      const existing = (await db.notes.where("courseId").equals(course).filter((n) => !n.deleted).toArray()).map((n) => n.title);
      const now = Date.now();
      const notes: Note[] = toNotes(chosen, { existing, untitled: t("notes.untitled"), picture: t("notion.picture") }).map((n, i) => ({
        id: crypto.randomUUID(), courseId: course, title: n.title, body: n.body, unit: n.unit, tags: ["notion"], versions: [], createdAt: now, updatedAt: now - i, // the first page stays first
      }));
      await db.notes.bulkPut(notes);
      setMade(notes);
      if (notes.some((n) => n.body.length >= MAX_NOTE)) toast(t("notion.cut"), 6000);
    } catch { setErr(t("notion.err.save")); }
    finally { setBusy(false); }
  }

  async function sheet() {
    if (!made) return;
    await db.notes.bulkUpdate(made.map((n) => ({ key: n.id, changes: { pinToCheatSheet: true, updatedAt: Date.now() } })));
    try { localStorage.setItem("havruta.sheet", JSON.stringify({ ...JSON.parse(localStorage.getItem("havruta.sheet") ?? "{}"), cols: 3 })); } catch { /* the sheet opens with its usual columns */ }
    onSheet(course);
  }
  async function undo() {
    if (!made) return;
    await db.notes.bulkUpdate(made.map((n) => ({ key: n.id, changes: { deleted: true, updatedAt: Date.now() } }))); // marked, so a cloud backup does not bring them back
    await db.flashcards.bulkUpdate(added.current.map((key) => ({ key, changes: { deleted: true, updatedAt: Date.now() } })));
    added.current = [];
    setMade(null); toast(t("notion.undone"));
  }

  if (cards && made) return <Suspense fallback={null}><NoteCards courseId={course} notes={made} onAdded={(ids) => added.current.push(...ids)} onClose={() => setCards(false)} /></Suspense>;

  return (
    <Modal wide onClose={onClose} title={<><AppIcon n="download" /> {t("notion.title")}</>}>
      {err && <Alert tone="error">{err}</Alert>}
      {made ? (
        <div className="space-y-3" data-testid="notion-done">
          <div className="flex items-center gap-3" role="status"><IconBadge n="check" tone="mint" size={44} /><div><p className="font-semibold">{t("notion.done", { count: made.length })}</p><p className="text-sm text-slate-600">{t("notion.next")}</p></div></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button onClick={() => void sheet()} className="!py-3"><AppIcon n="printer" /> {t("notion.sheet")}</Button>
            <Button onClick={() => setCards(true)} className="!py-3"><AppIcon n="layers" /> {t("notion.cards")}</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={() => onNotes(made[0].id, course)}><AppIcon n="notebook" /> {t("notion.open")}</Button>
            <Button variant="ghost" className="ms-auto" onClick={() => void undo()}><AppIcon n="undo" /> {t("notion.undo")}</Button>
          </div>
        </div>
      ) : !found ? (
        <>
          <input ref={input} type="file" multiple accept=".zip,.md,.markdown" className="hidden" data-testid="notion-file" onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void read([...e.dataTransfer.files]); }}
            className={`flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition ${drag ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50 hover:border-brand-400"}`}>
            <IconBadge n={busy ? "hourglass" : "upload"} tone="sky" size={48} />
            <span className="font-semibold">{busy ? t("notion.reading") : t("notion.drop")}</span>
            <span className="text-sm text-slate-600">{t("notion.how")}</span>
          </button>
          <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("notion.local")}</p>
        </>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field label={t("notion.course")}><CourseSelect required value={course} onPick={setCourse} none={t("groups.pickCourse")} /></Field>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium" role="status">{t("notion.chosen", { count: chosen.length, total: pages.length })}</span>
            <button type="button" className="min-h-9 rounded-lg px-2 text-brand-700 hover:bg-brand-50" onClick={() => setSkip(chosen.length ? new Set(pages.map((p) => p.path)) : new Set())}>{chosen.length ? t("notion.noneOf") : t("notion.all")}</button>
          </div>
          <ul className="max-h-[38dvh] divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
            {list.shown.map((p) => (
              <li key={p.path}><label className="flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-slate-50">
                <input type="checkbox" className="mt-1" checked={!skip.has(p.path)} onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(p.path)) n.add(p.path); return n; })} />
                <span className="min-w-0 flex-1"><bdi className="block break-words font-medium">{p.title || t("notes.untitled")}</bdi>
                  <span className="flex flex-wrap gap-x-3 text-xs text-slate-500">
                    {p.parent && <bdi className="max-w-full truncate"><AppIcon n="folder" /> {p.parent}</bdi>}
                    {!p.body && <span>{t("notion.empty")}</span>}
                    {p.formulas > 0 && <span>{t("notion.formulas", { count: p.formulas })}</span>}
                    {p.toggles > 0 && <span>{t("notion.toggles", { count: p.toggles })}</span>}
                    {p.images > 0 && <span>{t("notion.images", { count: p.images })}</span>}
                  </span></span>
              </label></li>
            ))}
          </ul>
          <ShowMore rest={list.rest} onMore={list.more} />
          {(found.tables > 0 || pages.some((p) => p.images)) && <p className="text-xs text-slate-500"><AppIcon n="info" /> {t("notion.left")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!course || !chosen.length || busy}><AppIcon n="download" /> {t("notion.import", { count: chosen.length })}</Button>
            <Button type="button" variant="subtle" onClick={() => setFound(null)}>{t("notion.other")}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
