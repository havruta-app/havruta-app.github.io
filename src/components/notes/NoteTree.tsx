/** The notebook as files: this course first, then the general notes and the other courses, with folders inside each. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course } from "../../db/db";
import { courseName, isHidden, useCoursePrefs } from "../../courses/prefs";
import { searchTexts } from "../../search/fuzzy";
import { addFolder, buildTree, cleanFolder, createNote, duplicateNote, foldersKv, GENERAL, giveFile, moveFolder, moveNote, noteHref, renameLinks, type Branch } from "../../notes/tree";
import type { Note } from "../../notes/notes";
import { courseLook } from "../look";
import { Modal } from "../Modal";
import { Button, Field, Input, Select } from "../ui";
import { toast } from "../fx";
import { AppIcon } from "../ui/AppIcons";
import type { MenuItem } from "../OverflowMenu";

export type NoteRow = Pick<Note, "id" | "courseId" | "title" | "body" | "folder" | "unit" | "tags" | "updatedAt" | "pinToCheatSheet" | "deleted">;
type Ask = { kind: "folder"; courseId: string; parent: string } | { kind: "renameFolder"; courseId: string; path: string } | { kind: "rename"; note: NoteRow } | { kind: "move"; note: NoteRow };
const OPEN = "havruta.notes.open";
const readOpen = (): string[] => { try { const x = JSON.parse(localStorage.getItem(OPEN) ?? "[]") as unknown; return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []; } catch { return []; } };

export function NoteTree({ courseId, all, sel, q, pinned, onShow, onCreate, compact }: { courseId: string; all: NoteRow[]; sel: string | null; q: string; pinned: boolean; onShow: (id: string) => void; onCreate: (folder?: string) => void; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const prefs = useCoursePrefs();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [], empty = useLiveQuery(foldersKv, []) ?? {};
  const [open, setOpen] = useState(() => new Set(readOpen()));
  const [menu, setMenu] = useState<{ at: HTMLElement; items: MenuItem[]; label: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const flip = (k: string, on = !open.has(k)) => { const n = new Set(open); if (on) n.add(k); else n.delete(k); setOpen(n); try { localStorage.setItem(OPEN, JSON.stringify([...n].slice(-200))); } catch { /* not remembered */ } };
  const when = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short" }), [i18n.language]);
  const nameOf = (id: string) => (id === GENERAL ? t("notes.general") : courseName(courses.find((c) => c.id === id), prefs) || t("notes.general"));
  const byCourse = useMemo(() => { const m = new Map<string, NoteRow[]>(); for (const n of [...all].sort((a, b) => b.updatedAt - a.updatedAt)) { const l = m.get(n.courseId); if (l) l.push(n); else m.set(n.courseId, [n]); } return m; }, [all]);
  // The folders on the way to the open note are open.
  const here = all.find((n) => n.id === sel), way = cleanFolder(here?.folder);
  useEffect(() => { if (!way) return; const n = new Set(open); way.split("/").forEach((_, i, a) => n.add(`${courseId}/${a.slice(0, i + 1).join("/")}`)); if (n.size !== open.size) setOpen(n); }, [way, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (n: NoteRow) => { if (n.courseId === courseId) onShow(n.id); else location.hash = noteHref(n); };
  const noteMenu = (n: NoteRow): MenuItem[] => [
    { icon: "pencil", label: t("notes.rename"), run: () => setAsk({ kind: "rename", note: n }) },
    { icon: "copy", label: t("notes.duplicate"), run: () => void duplicateNote(n.id).then((x) => x && (n.courseId === courseId ? onShow(x.id) : toast(t("notes.duplicated")))) },
    { icon: "folderOpen", label: t("notes.move"), run: () => setAsk({ kind: "move", note: n }) },
    { icon: "download", label: t("notes.saveMd"), run: () => void giveFile(n.title, n.body) },
    { icon: "trash", label: t("notes.delete"), danger: true, run: () => { void db.notes.update(n.id, { deleted: true, updatedAt: Date.now() }); toast(t("notes.deleted"), 8000, { label: t("dnd.undo"), run: () => void db.notes.update(n.id, { deleted: false, updatedAt: Date.now() }) }); } },
  ];
  const folderMenu = (c: string, b: Branch<NoteRow>): MenuItem[] => [
    ...(c === courseId ? [{ icon: "plus", label: t("notes.newHere"), run: () => { flip(`${c}/${b.path}`, true); onCreate(b.path); } }] : []),
    { icon: "folder", label: t("notes.newFolder"), run: () => setAsk({ kind: "folder", courseId: c, parent: b.path }) },
    { icon: "pencil", label: t("notes.rename"), run: () => setAsk({ kind: "renameFolder", courseId: c, path: b.path }) },
    { icon: "trash", label: t("notes.removeFolder"), run: () => void moveFolder(c, b.path, "").then(() => toast(t("notes.folderRemoved"))) },
  ];
  const more = (label: string, items: MenuItem[]) => <button type="button" className="nt-more" aria-haspopup="menu" aria-label={label} title={label} onClick={(e) => setMenu({ at: e.currentTarget, items, label })}><AppIcon n="dots" /></button>;
  const row = (n: NoteRow, where?: string) => (
    <li key={n.id} className="nt-row" data-on={n.id === sel || undefined}>
      <button type="button" data-note={n.id} onClick={() => go(n)} aria-current={n.id === sel ? "true" : undefined} className="nt-name">
        <AppIcon n={n.pinToCheatSheet ? "pin" : "file"} /><span className="min-w-0 flex-1"><bdi className="block truncate">{n.title}</bdi><small className="block truncate">{where ?? [n.unit, when.format(n.updatedAt)].filter(Boolean).join(" · ")}</small></span>
      </button>
      {more(t("notes.fileMenu", { title: n.title }), noteMenu(n))}
    </li>
  );
  const branch = (c: string, b: Branch<NoteRow>): ReactNode => (
    <ul className="nt-list">
      {b.folders.map((f) => { const k = `${c}/${f.path}`, on = open.has(k); return (
        <li key={k}><div className="nt-row"><button type="button" data-folder={f.path} aria-expanded={on} onClick={() => flip(k)} className="nt-name"><span className="nt-turn" data-on={on || undefined}><AppIcon n="chevron" /></span><AppIcon n={on ? "folderOpen" : "folder"} /><bdi className="min-w-0 flex-1 truncate">{f.name}</bdi><small>{f.count || ""}</small></button>{more(t("notes.folderMenu", { name: f.name }), folderMenu(c, f))}</div>
          {on && (f.count || f.folders.length ? branch(c, f) : <p className="nt-none">{t("notes.emptyFolder")}</p>)}</li>); })}
      {b.notes.map((n) => row(n))}
    </ul>
  );
  const treeOf = (c: string) => buildTree(byCourse.get(c) ?? [], empty[c], i18n.language);
  const mine = byCourse.get(courseId) ?? [], own = pinned ? mine.filter((n) => n.pinToCheatSheet) : mine;
  const find = (list: NoteRow[]) => searchTexts(q, list, (n) => [[n.title, 5], [(n.body.match(/^#{1,6} .+$/gm) ?? []).join(" "), 2], [`${n.tags.join(" ")} ${n.unit ?? ""} ${n.folder ?? ""}`, 2], [n.body, 1]], (n) => n.updatedAt).list;
  const hits = q.trim() ? find(own) : [], others = q.trim() && !pinned && !compact ? find(all.filter((n) => n.courseId !== courseId)).slice(0, 20) : [];
  const live = courses.filter((c) => c.id !== courseId && !isHidden(c.id, prefs)), shelf: { id: string; course?: Course }[] = [...(courseId === GENERAL ? [] : [{ id: GENERAL }]), ...live.map((course) => ({ id: course.id, course })).sort((a, b) => (byCourse.get(b.id)?.length ?? 0) - (byCourse.get(a.id)?.length ?? 0) || nameOf(a.id).localeCompare(nameOf(b.id), i18n.language))];

  return (
    <div className="nt">
      {q.trim() || pinned ? (<>
        {(q.trim() ? hits : own).length ? <ul className="nt-list">{(q.trim() ? hits : own).map((n) => row(n, n.folder))}</ul> : !others.length && <p className="nt-none">{t("notes.noneFound")}</p>}
        {others.length > 0 && <><h3 className="nt-head">{t("notes.elsewhere")}</h3><ul className="nt-list">{others.map((n) => row(n, nameOf(n.courseId)))}</ul></>}
      </>) : (<>
        {!mine.length && !(empty[courseId]?.length) ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">{t("notes.empty")}</p> : branch(courseId, treeOf(courseId))}
        {!compact && shelf.length > 0 && <>
          <h3 className="nt-head">{t("notes.otherBooks")}</h3>
          <ul className="nt-list">{shelf.map(({ id, course }) => { const k = `@${id}`, on = open.has(k), n = byCourse.get(id)?.length ?? 0; return (
            <li key={id} style={course && courseLook(course).vars}><div className="nt-row"><button type="button" data-shelf={id} aria-expanded={on} onClick={() => flip(k)} className="nt-name"><span className="nt-turn" data-on={on || undefined}><AppIcon n="chevron" /></span><i aria-hidden className="nt-dot" /><bdi className="min-w-0 flex-1 truncate">{nameOf(id)}</bdi><small>{n || ""}</small></button>
              <button type="button" className="nt-more" aria-label={t("notes.newIn", { name: nameOf(id) })} title={t("notes.newIn", { name: nameOf(id) })} onClick={() => void createNote({ courseId: id, title: t("notes.untitled") }).then((x) => { location.hash = noteHref(x); })}><AppIcon n="plus" /></button></div>
              {on && (n || empty[id]?.length ? branch(id, treeOf(id)) : <p className="nt-none">{t("notes.emptyBook")}</p>)}</li>); })}</ul>
        </>}
      </>)}
      {menu && <PopMenu {...menu} onClose={() => setMenu(null)} />}
      {ask && <AskName key={ask.kind} ask={ask} courses={[GENERAL, courseId, ...live.map((c) => c.id)].filter((x, i, a) => a.indexOf(x) === i)} nameOf={nameOf} folders={(c) => { const out: string[] = [], go = (b: Branch<NoteRow>) => b.folders.forEach((f) => { out.push(f.path); go(f); }); go(treeOf(c)); return out; }}
        onFolder={(c, p) => { flip(`${c}/${p}`, true); }} onMoved={(n, c) => { if (c !== courseId && n.id === sel) location.hash = noteHref({ id: n.id, courseId: c }); }} onClose={() => setAsk(null)} />}
    </div>
  );
}

/** The "⋯" of a row. It floats above the page, so a scrolling list can't cut it. */
function PopMenu({ at, items, label, onClose }: { at: HTMLElement; items: MenuItem[]; label: string; onClose: () => void }) {
  const { i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => { const r = at.getBoundingClientRect(), w = box.current!.offsetWidth, h = box.current!.offsetHeight; setPos({ top: r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4, left: Math.min(Math.max(8, i18n.dir() === "rtl" ? r.left : r.right - w), innerWidth - w - 8) }); }, [at, i18n]);
  useEffect(() => { if (pos) box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true }); }, [pos]);
  useEffect(() => { const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); }; const from = at.getBoundingClientRect().top, slid = () => { if (Math.abs(at.getBoundingClientRect().top - from) > 8) onClose(); };
    addEventListener("pointerdown", away); addEventListener("scroll", slid, true); return () => { removeEventListener("pointerdown", away); removeEventListener("scroll", slid, true); }; }, [onClose, at]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); at.focus(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")]; all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus(); }
  };
  return createPortal(<div ref={box} role="menu" aria-label={label} onKeyDown={key} className="nt-menu" style={pos ?? { top: 0, left: 0, visibility: "hidden" }}>
    {items.map((x) => <button key={x.label} type="button" role="menuitem" data-danger={x.danger || undefined} onClick={() => { onClose(); x.run(); }}><AppIcon n={x.icon} /> {x.label}</button>)}
  </div>, document.body);
}

function AskName({ ask, courses, nameOf, folders, onFolder, onMoved, onClose }: { ask: Ask; courses: string[]; nameOf: (id: string) => string; folders: (courseId: string) => string[]; onFolder: (courseId: string, path: string) => void; onMoved: (n: NoteRow, courseId: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const old = ask.kind === "rename" ? ask.note.title : ask.kind === "renameFolder" ? ask.path.split("/").pop()! : "";
  const [name, setName] = useState(old), [to, setTo] = useState(ask.kind === "move" ? ask.note.courseId : ""), [folder, setFolder] = useState(ask.kind === "move" ? cleanFolder(ask.note.folder) : "");
  async function save() {
    const x = name.trim();
    if (ask.kind === "move") { await moveNote(ask.note.id, to, folder); onMoved(ask.note, to); toast(t("notes.moved", { name: nameOf(to) })); }
    else if (!x) return;
    else if (ask.kind === "folder") onFolder(ask.courseId, await addFolder(ask.courseId, `${ask.parent}/${x.replace(/\//g, "-")}`));
    else if (ask.kind === "renameFolder") await moveFolder(ask.courseId, ask.path, [...ask.path.split("/").slice(0, -1), x.replace(/\//g, "-")].join("/"));
    else { await db.notes.update(ask.note.id, { title: x, updatedAt: Date.now() }); await renameLinks(ask.note.id, ask.note.title, x); }
    onClose();
  }
  const title = t(ask.kind === "move" ? "notes.move" : ask.kind === "folder" ? "notes.newFolder" : "notes.rename");
  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {ask.kind === "move" ? <>
          <Field label={t("notes.moveCourse")}><Select value={to} onChange={(e) => { setTo(e.target.value); setFolder(""); }}>{courses.map((c) => <option key={c} value={c}>{nameOf(c)}</option>)}</Select></Field>
          <Field label={t("notes.moveFolder")}><Select value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">{t("notes.noFolder")}</option>{folders(to).map((f) => <option key={f} value={f}>{f.replace(/\//g, " / ")}</option>)}</Select></Field>
        </> : <Input autoFocus dir="auto" value={name} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} aria-label={t(ask.kind === "rename" ? "notes.title" : "notes.folderName")} placeholder={t(ask.kind === "rename" ? "notes.title" : "notes.folderName")} />}
        <Button type="submit" disabled={ask.kind !== "move" && !name.trim()}><AppIcon n="check" /> {t(ask.kind === "folder" ? "notes.createFolder" : "common.save")}</Button>
      </form>
    </Modal>
  );
}
