/** The side of the shelf: where to look (all, pinned, a semester), and every notebook with its folders. A drawer on a narrow screen. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { bookHref, lastOf, parentOf, cleanFolder } from "../../notes/tree";
import { fits } from "../../notes/semesters";
import { semLabel } from "../../util/semester";
import { AppIcon } from "../ui/AppIcons";
import { bookVars } from "./BookDialogs";
import { SyncPill } from "./DiskBar";
import type { Book } from "./rows";

export const folderHref = (book: string, path: string) => `${bookHref(book)}${path ? `?in=${encodeURIComponent(path)}` : ""}`;
type Drop = (book: string, folder: string) => Record<string, unknown>;

export function Rail({ books, sems, current, filter, onFilter, target, now }: { books: Book[]; sems: string[]; /** The semester we are in. */ current?: string; filter: string; onFilter: (f: string) => void; target: Drop; now: number }) {
  const { t, i18n } = useTranslation(), [open, setOpen] = useState(new Set<string>());
  const go = (f: string, icon: string, label: string, note?: string) => { const n = books.filter((b) => fits(b, f, now)).length; return <li key={f}><button type="button" data-filter={f} aria-pressed={filter === f} onClick={() => onFilter(f)} className="rl-go"><AppIcon n={icon} /><span className="min-w-0 flex-1 truncate">{label}{note && <small> · {note}</small>}</span><small>{n || ""}</small></button></li>; };
  const flip = (k: string) => { const n = new Set(open); if (!n.delete(k)) n.add(k); setOpen(n); };
  const tree = [...books].filter((b) => b.notes.length + b.files.length + b.folders.length > 0 || b.extra).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title, i18n.language, { numeric: true }));
  const branch = (b: Book, at: string, deep: number) => {
    const kids = b.folders.filter((f) => parentOf(f) === at).sort((x, y) => lastOf(x).localeCompare(lastOf(y), i18n.language, { numeric: true }));
    return kids.map((f): React.ReactNode => { const k = `${b.id}/${f}`, more = b.folders.some((x) => parentOf(x) === f), n = [...b.notes.map((x) => cleanFolder(x.folder)), ...b.files.map((x) => cleanFolder(x.dir))].filter((x) => x === f || x.startsWith(`${f}/`)).length;
      return <li key={f}><div className="rl-row nt-drop" style={{ paddingInlineStart: `${deep * 0.9}rem` }} {...target(b.id, f)}>{more ? turn(k, lastOf(f)) : <span className="rl-turn" />}<a href={folderHref(b.id, f)} className="rl-go" data-rail-folder={f} draggable={false}><AppIcon n="folder" /><bdi className="min-w-0 flex-1 truncate">{lastOf(f)}</bdi><small>{n || ""}</small></a></div>{more && open.has(k) && <ul>{branch(b, f, deep + 1)}</ul>}</li>; });
  };
  const turn = (k: string, name: string) => <button type="button" className="rl-turn" aria-expanded={open.has(k)} aria-label={t("books.rail.open", { name })} onClick={() => flip(k)}><span className="nt-turn" data-on={open.has(k) || undefined}><AppIcon n="chevron" /></span></button>;
  return <nav className="rl" aria-label={t("books.rail.title")} data-rail>
    <div className="rl-scroll">
      <ul>{go("all", "notebook", t("books.rail.all"))}{go("pinned", "pin", t("books.filters.pinned"))}{go("recent", "history", t("books.filters.recent"))}{go("personal", "user", t("books.filters.personal"))}{!sems.length && go("courses", "cap", t("books.filters.courses"))}</ul>
      {sems.length > 0 && <><h2>{t("books.rail.semesters")}</h2><ul>{sems.map((s) => go(`sem:${s}`, "calendar", semLabel(s, t), s === current ? t("books.rail.now") : undefined))}</ul></>}
      {tree.length > 0 && <><h2>{t("books.rail.folders")}</h2><ul>{tree.map((b) => <li key={b.id} style={bookVars(b)}><div className="rl-row nt-drop" {...target(b.id, "")}>{b.folders.length ? turn(b.id, b.title) : <span className="rl-turn" />}<a href={bookHref(b.id)} className="rl-go" data-rail-book={b.id} draggable={false}><i aria-hidden className="rl-tab" /><bdi className="min-w-0 flex-1 truncate">{b.title}</bdi><small>{b.notes.length + b.files.length || ""}</small></a></div>{open.has(b.id) && <ul>{branch(b, "", 1)}</ul>}</li>)}</ul></>}
    </div>
    <div className="rl-foot"><SyncPill /></div>
  </nav>;
}
