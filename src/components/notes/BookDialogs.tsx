/** The small windows of the notebooks: a new one, its color and cover, its course, taking it away, moving things, a new page and files of the course. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { db, type Course } from "../../db/db";
import { collectFiles, type BulkFile } from "../../moodle/bulkDownload";
import { canDrop, COVERS, createBook, linkBook, patchBook, removeBook, type Cover, type Thing } from "../../notes/books";
import { semesterChoices } from "../../notes/semesters";
import { placeIn } from "../../notes/tree";
import { semLabel } from "../../util/semester";
import type { Look } from "../../pdf-studio/engine/model";
import { PaperPick } from "../../pdf-studio/PaperPick";
import { ColorSwatches, colorTarget } from "../CourseColor";
import { toast } from "../fx";
import { courseLook } from "../look";
import { Modal } from "../Modal";
import { Button, Field, Input, Select } from "../ui";
import { AppIcon } from "../ui/AppIcons";
import { EXTRA_TONES, isTone, TONES, toneVars, type Tone } from "../ui/palette";
import { useMove } from "./dnd";
import type { Book } from "./rows";

/** The color of the course when there is one, else the student's choice, else one that follows from the notebook itself. */
export const bookVars = (b: Pick<Book, "id" | "course" | "color">) => (b.color && isTone(b.color) && !b.course ? toneVars(b.color) : b.course ? courseLook(b.course).vars : toneVars(b.id === "general" ? "slate" : TONES[[...b.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length]));

function Covers({ v, on, vars }: { v: Cover; on: (x: Cover) => void; vars: React.CSSProperties }) {
  const { t } = useTranslation();
  return <div role="radiogroup" aria-label={t("books.cover")} className="flex flex-wrap gap-3" style={vars}>{COVERS.map((x) => <button key={x} type="button" role="radio" aria-checked={v === x} aria-label={t(`books.covers.${x}`)} title={t(`books.covers.${x}`)} onClick={() => on(x)} className="bk-pick"><span className="bk-cover" data-cover={x} /></button>)}</div>;
}
const Tones = ({ v, on }: { v: string; on: (x: Tone) => void }) => { const { t } = useTranslation(); return <div role="radiogroup" aria-label={t("color.title")} className="flex flex-wrap gap-1">{[...TONES, ...EXTRA_TONES].map((x) => <button key={x} type="button" role="radio" aria-checked={v === x} data-tone={x} aria-label={t(`color.names.${x}`)} title={t(`color.names.${x}`)} onClick={() => on(x)} className="flex h-11 w-11 items-center justify-center rounded-full"><span aria-hidden className={`h-8 w-8 rounded-full ${v === x ? "ring-2 ring-slate-800 ring-offset-2 ring-offset-white" : ""}`} style={{ ...toneVars(x), background: "var(--course-accent)" }} /></button>)}</div>; };
function CoursePick({ v, on }: { v: string; on: (id: string) => void }) {
  const { t, i18n } = useTranslation(), prefs = useCoursePrefs(), courses = (useLiveQuery(() => db.courses.toArray(), []) ?? []).filter((c) => !isHidden(c.id, prefs)).map((c) => ({ id: c.id, name: courseName(c, prefs) })).sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  return <Field label={t("books.course")}><Select value={v} onChange={(e) => on(e.target.value)}><option value="">{t("books.noCourse")}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>;
}

export function NewBook({ onMade, onClose }: { onMade: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation(), [title, setTitle] = useState(""), [course, setCourse] = useState(""), [color, setColor] = useState<Tone>("sky"), [cover, setCover] = useState<Cover>("plain"), rec = useLiveQuery(async () => (course ? await db.courses.get(course) : undefined), [course]);
  return (
    <Modal title={t("books.new")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void createBook({ title, courseId: course || undefined, color, cover }).then((b) => { onClose(); onMade(b.id); }); }}>
        <Field label={t("books.name")}><Input autoFocus className="bk-field" dir="auto" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={t("books.namePh")} /></Field>
        <CoursePick v={course} on={setCourse} />
        {!course && <Tones v={color} on={setColor} />}
        <Covers v={cover} on={setCover} vars={rec ? courseLook(rec).vars : toneVars(color)} />
        <Button type="submit" disabled={!title.trim()}><AppIcon n="plus" /> {t("books.create")}</Button>
      </form>
    </Modal>
  );
}
export function RenameBook({ book, onClose }: { book: Book; onClose: () => void }) {
  const { t } = useTranslation(), [v, setV] = useState(book.title);
  return <Modal title={t("notes.rename")} onClose={onClose}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (v.trim() || !book.extra) void patchBook(book.id, { title: v.trim().slice(0, 80) }).then(onClose); }}>
    <Input autoFocus className="bk-field" dir="auto" value={v} maxLength={80} aria-label={t("books.name")} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} />{!book.extra && <p className="text-xs text-slate-500">{t("books.renameCourse")}</p>}<Button type="submit" disabled={book.extra && !v.trim()}><AppIcon n="check" /> {t("common.save")}</Button></form></Modal>;
}
export function BookLook({ book, onClose }: { book: Book; onClose: () => void }) {
  const { t } = useTranslation();
  return <Modal title={t("books.look")} onClose={onClose}><div className="space-y-4">
    {book.course ? <div className="space-y-1"><ColorSwatches target={colorTarget(book.course)} /><p className="text-xs text-slate-500">{t("color.everywhere")}</p></div> : <Tones v={book.color ?? ""} on={(color) => void patchBook(book.id, { color })} />}
    <Covers v={book.cover} on={(cover) => void patchBook(book.id, { cover })} vars={bookVars(book)} /></div></Modal>;
}
export function LinkBook({ book, onClose }: { book: Book; onClose: () => void }) {
  const { t } = useTranslation(), [v, setV] = useState(book.course?.id ?? "");
  return <Modal title={t("books.link")} onClose={onClose}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void linkBook(book.id, v || undefined).then(onClose); }}><CoursePick v={v} on={setV} /><p className="text-xs text-slate-500">{t("books.linkHint")}</p><Button type="submit"><AppIcon n="check" /> {t("common.save")}</Button></form></Modal>;
}
/** A notebook with no course can still belong to a semester. */
export function BookSemester({ book, sems, onClose }: { book: Book; sems: string[]; onClose: () => void }) {
  const { t } = useTranslation(), [v, setV] = useState(book.semester ?? "");
  return <Modal title={t("books.semester")} onClose={onClose}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void patchBook(book.id, { semester: v || undefined }).then(onClose); }}><Field label={t("books.semesterOf")}><Select value={v} onChange={(e) => setV(e.target.value)}><option value="">{t("books.noSemester")}</option>{semesterChoices(sems).map((s) => <option key={s} value={s}>{semLabel(s, t)}</option>)}</Select></Field><Button type="submit"><AppIcon n="check" /> {t("common.save")}</Button></form></Modal>;
}
export function RemoveBook({ book, onDone, onClose }: { book: Book; onDone: () => void; onClose: () => void }) {
  const { t } = useTranslation(), n = book.notes.length + book.files.length, end = (keep: boolean) => void removeBook(book.id, book.title, keep).then(() => { onClose(); onDone(); toast(t("books.removed"), 5000); });
  return <Modal title={t("books.removeTitle", { name: book.title })} onClose={onClose}><div className="space-y-3 text-sm"><p>{n ? t("books.removeText", { count: n }) : t("books.removeEmpty")}</p><p className="text-xs text-slate-500">{t("books.removeOutside")}</p>
    <div className="flex flex-wrap gap-2">{n > 0 && <Button onClick={() => end(true)}><AppIcon n="folderOpen" /> {t("books.removeKeep")}</Button>}<Button variant={n ? "subtle" : "primary"} data-remove-all onClick={() => end(false)}><AppIcon n="trash" /> {t(n ? "books.removeAll" : "books.remove")}</Button></div></div></Modal>;
}
/** "Move to…": the way to arrange things on a phone and from the keyboard. */
export function MoveThing({ x, name, books, onClose }: { x: Thing; name: string; books: Book[]; onClose: () => void }) {
  const { t } = useTranslation(), from = x.kind === "folder" ? x.path.split("/").slice(0, -1).join("/") : x.folder, [to, setTo] = useState(x.book), [folder, setFolder] = useState(from), move = useMove();
  const at = books.find((b) => b.id === to), ok = canDrop(x, to, folder);
  return <Modal title={t("books.moveTo")} onClose={onClose}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) void move(x, to, folder, folder ? folder.split("/").pop()! : at?.title ?? "").then((y) => y && onClose()); }}>
    <p className="truncate text-sm font-medium" dir="auto">{name}</p>
    <Field label={t("books.book")}><Select value={to} onChange={(e) => { setTo(e.target.value); setFolder(""); }}>{books.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</Select></Field>
    <Field label={t("notes.moveFolder")}><Select value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">{t("books.top")}</option>{(at?.folders ?? []).filter((f) => x.kind !== "folder" || x.book !== to || !(f === x.path || f.startsWith(`${x.path}/`))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((f) => <option key={f} value={f}>{f.replace(/\//g, " / ")}</option>)}</Select></Field>
    <Button type="submit" disabled={!ok}><AppIcon n="folderOpen" /> {t("books.move")}</Button></form></Modal>;
}
export function NewPage({ book, folder, onMade, onClose }: { book: string; folder: string; onMade: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation(), [title, setTitle] = useState(""), [paper, setPaper] = useState<Look>({ tpl: "lined" }), [busy, setBusy] = useState(false);
  return <Modal wide title={<><AppIcon n="pencil" /> {t("books.add.canvas")}</>} onClose={onClose}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (busy) return; setBusy(true); void import("../../pdf-studio/newBook").then((m) => m.newNotebook(book, title || t("books.pageName"), paper, folder)).then((id) => { onClose(); onMade(id); }).catch(() => { setBusy(false); toast(t("pdfst.saveFailed"), 5000); }); }}>
    <Field label={t("books.pageTitle")}><Input autoFocus className="bk-field" dir="auto" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={t("books.pageName")} /></Field><PaperPick v={paper} on={setPaper} /><Button type="submit" disabled={busy}>{t("books.createPage")}</Button></form></Modal>;
}

const SHOWN = ["pdf", "ppt", "pptx", "doc", "docx", "png", "jpg", "jpeg", "md", "txt"];
/** Slides and pages of the course, copied into the notebook to write on. */
export function CourseFiles({ course, book, folder, onMade, onClose }: { course: Course; book: string; folder: string; onMade: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation(), sections = useLiveQuery(() => db.sections.where("courseId").equals(course.id).toArray(), [course.id]), [pick, setPick] = useState(new Set<string>()), [q, setQ] = useState(""), [busy, setBusy] = useState(0);
  const files = useMemo(() => collectFiles(sections ?? []).filter((f) => SHOWN.includes(f.name.split(".").pop()!.toLowerCase())), [sections]), shown = files.filter((f) => !q.trim() || `${f.name} ${f.section} ${f.folder}`.toLowerCase().includes(q.trim().toLowerCase())), groups = [...new Set(shown.map((f) => f.section))];
  const flip = (f: BulkFile) => { const n = new Set(pick); if (!n.delete(f.url)) n.add(f.url); setPick(n); };
  async function bring() {
    const list = files.filter((f) => pick.has(f.url)), place = await placeIn(book); setBusy(list.length); let last = "", bad = 0;
    const { addPdf } = await import("../../pdf-studio/newBook"), { pdfBytes } = await import("../../pdf-studio/moodle"), { loadFile } = await import("../Materials"), { diskSoon } = await import("../../notes/disk");
    for (const f of list) {
      const pdf = /\.pdf$/i.test(f.name);
      try { const b = pdf ? await pdfBytes(course.id, f.url, f.name) : await loadFile(course.id, { fileurl: f.url }), rec = new File([b], f.name, { type: b.type }), more = { ...place, dir: folder || undefined }; if (pdf) last = (await addPdf(place.courseId, rec, more)).id; else { const { toMyFile } = await import("../../notes/importFiles"), x = await toMyFile(rec, place.courseId, more); await db.myFiles.put(x); last ||= x.id; } } catch (e) { console.warn("course file", (e as Error).message); bad++; }
      setBusy((n) => n - 1);
    }
    diskSoon("", 60); setBusy(0); if (bad) toast(t("books.importBad", { count: bad }), 6000); else toast(t("books.imported", { count: list.length })); if (last) { onClose(); onMade(last); }
  }
  return <Modal wide title={t("books.add.course")} onClose={onClose}><div className="space-y-3">
    {files.length > 8 && <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("books.findFile")} aria-label={t("books.findFile")} />}
    {sections && !files.length && <p className="text-sm text-slate-600">{t("books.noFiles")}</p>}
    <div className="nb-files space-y-3" data-course-files>{groups.map((g) => <fieldset key={g}><legend className="text-xs font-semibold text-slate-600" dir="auto">{g}</legend>{shown.filter((f) => f.section === g).map((f) => <label key={f.url} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-slate-50"><input type="checkbox" checked={pick.has(f.url)} onChange={() => flip(f)} /><AppIcon n={/\.pdf$/i.test(f.name) ? "book" : "file"} /><span className="min-w-0 flex-1 truncate"><bdi>{f.name}</bdi></span></label>)}</fieldset>)}</div>
    <Button disabled={!pick.size || busy > 0} onClick={() => void bring()}><AppIcon n="download" /> {busy ? t("myNotes.importing", { n: busy }) : pick.size ? t("books.bring", { count: pick.size }) : t("books.pickFiles")}</Button></div></Modal>;
}
