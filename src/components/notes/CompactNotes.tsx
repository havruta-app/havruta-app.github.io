/** The notebook in one narrow column, beside a PDF (StudyStudio): a short list and the open note. */
import "./notes.css";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { diskSoon } from "../../notes/disk";
import { createNote, noteHref, resolveLink } from "../../notes/tree";
import { toast } from "../fx";
import { WikiContext } from "../Markdown";
import { Button } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { NoteEditor } from "./NoteEditor";
import { useShelf } from "./rows";

export function CompactNotes({ courseId, courseName }: { courseId: string; courseName: string }) {
  const { t } = useTranslation(), shelf = useShelf(), [sel, setSel] = useState<string | null>(null), [fresh, setFresh] = useState(""), mine = [...(shelf?.byId.get(courseId)?.notes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt), id = sel ?? mine[0]?.id ?? null;
  const loaded = useLiveQuery(async () => (id ? ((await db.notes.get(id)) ?? null) : null), [id]), note = loaded && loaded.id === id && !loaded.deleted ? loaded : null, all = shelf?.notes ?? [];
  const create = async (title = t("notes.untitled")) => { const next = crypto.randomUUID(); setFresh(next); setSel(next); await createNote({ id: next, courseId, title }); diskSoon(next, 60); };
  const open = (n: { id: string; courseId: string }) => { if (n.courseId === courseId) setSel(n.id); else location.hash = noteHref(n); };
  if (id && !sel && mine[0]) setSel(mine[0].id); // the first one stays, also when another is written to
  return (
    <WikiContext.Provider value={(title) => { const hit = resolveLink(all, courseId, title); if (hit) open(all.find((n) => n.id === hit.id)!); else void create(title); }}>
      <div className="space-y-3"><Button className="w-full" onClick={() => void create()}><AppIcon n="plus" /> {t("notes.new")}</Button>
        <div className="nt-short"><ul className="nt-list">{mine.map((n) => <li key={n.id} className="nt-row" data-on={n.id === id || undefined}><button type="button" data-note={n.id} className="nt-name" aria-current={n.id === id ? "true" : undefined} onClick={() => setSel(n.id)}><AppIcon n="file" /><bdi className="min-w-0 flex-1 truncate">{n.title}</bdi></button></li>)}</ul></div>
        {note && <NoteEditor key={note.id} note={note} all={all} options={all.filter((n) => n.id !== id && n.courseId === courseId).map((n) => ({ id: n.id, title: n.title }))} nameOf={(x) => shelf?.byId.get(x)?.title ?? ""} fresh={fresh === note.id} onNew={(title) => { if (!resolveLink(all, courseId, title)) void createNote({ courseId, title }).then(() => toast(t("notes.linkedMade", { title }))); }} onOpen={open} compact onSheet={() => {}} courseName={courseName} onList={() => setSel(null)} />}
      </div>
    </WikiContext.Provider>
  );
}
