/**
 * One notebook opened on the table: its folders stand as notebooks of their own, and every note, page and file is a small
 * sheet that shows what is on it (a PDF: the page it was left on). A click on a folder goes into it; the address follows,
 * so Back goes out again. The same things as in BookTree, which is the list view.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { thumbOf } from "../../notes/thumbs";
import { lastOf, parentOf } from "../../notes/tree";
import { passes, sorted, stamp } from "../../notes/order";
import { searchTexts } from "../../search/fuzzy";
import { Markdown, StillContext } from "../Markdown";
import { AppIcon } from "../ui/AppIcons";
import { EXTRA_TONES, TONES, toneVars, type Preset } from "../ui/palette";
import { iconOf, itemsOf, kindOf, Naming, textsOf, useActs, type Item, type TreeProps } from "./BookTree";
import { drag, useDrop } from "./dnd";
import { PopMenu } from "./PopMenu";
import type { FileRow } from "./rows";

const PAINT: Preset[] = [...TONES, ...EXTRA_TONES];
/** A colour for each folder, by its name. Those beside each other get different ones, as long as there are enough. */
export function tonesOf(paths: string[]): Map<string, Preset> {
  const out = new Map<string, Preset>(), used = new Set<number>();
  for (const p of paths) { let i = [...lastOf(p)].reduce((n, c) => (n * 33 + c.charCodeAt(0)) >>> 0, 5) % PAINT.length; if (used.size === PAINT.length) used.clear(); while (used.has(i)) i = (i + 1) % PAINT.length; used.add(i); out.set(p, PAINT[i]); }
  return out;
}

export function BookGrid(p: TreeProps & { /** What to do in an empty folder. */ bare: ReactNode }) {
  const { book, folder, q, pinned, sort, only, onShow, onFolder } = p, { t, i18n } = useTranslation(), items = useMemo(() => itemsOf(book), [book]);
  const act = useActs(p), { target } = useDrop({ nameOf: p.nameOf, onFiles: p.onFiles }), when = useMemo(() => stamp(i18n.language, { day: "numeric", month: "short" }), [i18n.language]), coll = useMemo(() => new Intl.Collator(i18n.language, { numeric: true }), [i18n.language]);
  const kids = useMemo(() => book.folders.filter((f) => parentOf(f) === folder).sort((a, b) => coll.compare(lastOf(a), lastOf(b))), [book, folder, coll]);
  const looking = !!q.trim(), some = only !== "all", flat = looking || pinned || some, now = Date.now(), all = useMemo(() => sorted(items.filter((x) => (!pinned || (x.kind === "note" && x.note.pinToCheatSheet)) && passes(x, only, now)), sort, coll), [items, pinned, only, sort, coll]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = looking ? searchTexts(q, all, textsOf, (x) => x.at).list : pinned ? all : all.filter((x) => x.folder === folder || (some && (!folder || x.folder.startsWith(`${folder}/`))));
  const dirs = some ? [] : looking ? book.folders.filter((f) => lastOf(f).toLowerCase().includes(q.trim().toLowerCase())) : pinned ? [] : kids;
  const tones = tonesOf(dirs), more = (label: string, make: () => Parameters<typeof act.more>[1] extends () => infer R ? R : never) => <span className="bg-more">{act.more(label, make)}</span>;
  const inside = (path: string) => { const n = book.folders.filter((f) => parentOf(f) === path).length, m = items.filter((x) => x.folder === path || x.folder.startsWith(`${path}/`)).length; return [n ? t("books.folders", { count: n }) : "", m || !n ? t("books.items", { count: m }) : ""].filter(Boolean).join(" · "); };

  return (
    <div className="bg" data-inside onContextMenu={(e) => { const b = (e.target as HTMLElement).closest("li")?.querySelector<HTMLElement>(".nt-more"); if (b) { e.preventDefault(); b.click(); } }}>
      {dirs.length > 0 && <ul className="bg-grid" data-folders>{dirs.map((path) => { const name = lastOf(path), on = act.naming === `/${path}`; return (
        <li key={path} style={toneVars(tones.get(path)!)} className="nt-drop" {...(on ? {} : drag({ kind: "folder", book: book.id, path }, name))} {...target(book.id, path)}>
          {on ? <div className="bg-folder"><Naming icon="folder" name={name} label={t("notes.folderName")} onDone={(v) => void act.rename(path, v)} /></div>
            : <button type="button" data-folder={path} className="bg-open" onClick={() => onFolder(path)} onKeyDown={act.keys(`/${path}`)}><span className="bg-folder"><AppIcon n="folder" /><span className="bg-name"><bdi>{name}</bdi></span></span><small>{looking && parentOf(path) ? parentOf(path).replace(/\//g, " / ") : inside(path)}</small></button>}
          {!on && more(t("notes.folderMenu", { name }), () => act.folderMenu(path))}
        </li>); })}</ul>}
      {list.length > 0 && <ul className="bg-grid" data-sheets>{list.map((x) => { const on = act.naming === x.id, fixed = x.kind === "file" && (x.file.far || x.file.source === "folder"); return (
        <li key={x.id} {...(on || fixed ? {} : drag({ kind: x.kind, id: x.id, book: book.id, folder: x.folder }, x.title))}>
          <button type="button" tabIndex={on ? -1 : undefined} {...(x.kind === "note" ? { "data-note": x.id } : { "data-file": x.id })} data-kind={kindOf(x)} aria-label={x.title || t("tools.untitled")} className="bg-open" onClick={() => onShow(x)} onKeyDown={act.keys(x.id)}>
            <Sheet x={x} />{!on && <><span className="bg-title">{x.kind === "note" && x.note.pinToCheatSheet && <AppIcon n="pin" />}<bdi>{x.title || t("tools.untitled")}</bdi></span><small>{[(some || !flat) && when(x.at), flat && (x.folder.replace(/\//g, " / ") || (!some && t("books.top")))].filter(Boolean).join(" · ")}</small></>}</button>
          {on ? <div className="bg-naming"><Naming icon={iconOf(x)} name={x.title} label={t("notes.rename")} onDone={(v) => void act.rename(x, v)} /></div> : !(x.kind === "file" && x.file.far) && more(t("notes.fileMenu", { title: x.title }), () => act.itemMenu(x))}
        </li>); })}</ul>}
      {!dirs.length && !list.length && <div className="bg-none"><p>{t(flat ? "notes.noneFound" : "books.emptyHere")}</p>{!flat && p.bare}</div>}
      {act.menu && <PopMenu {...act.menu} onClose={act.closeMenu} />}
    </div>
  );
}

/** The sheet itself. What is far from the screen is not drawn. */
function Sheet({ x }: { x: Item }) {
  const box = useRef<HTMLSpanElement>(null), [near, setNear] = useState(false);
  useEffect(() => { const o = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) { setNear(true); o.disconnect(); } }, { rootMargin: "240px" }); o.observe(box.current!); return () => o.disconnect(); }, []);
  const kind = kindOf(x); let body: ReactNode = null;
  if (x.kind === "note") body = near && x.note.body.trim() ? <StillContext.Provider value><span className="bg-note" inert aria-hidden><Markdown text={startOf(x.note.body)} /></span></StillContext.Provider> : <span className="bg-blank" aria-hidden />;
  else body = near ? <Shot f={x.file} icon={iconOf(x)} /> : null;
  return <span ref={box} className="bg-sheet" data-sheet={kind}>{body}</span>;
}
function Shot({ f, icon }: { f: FileRow; icon: string }) {
  const [src, setSrc] = useState<string | null>(null), [none, setNone] = useState(f.kind !== "pdf" && f.kind !== "image");
  useEffect(() => { let on = true, made = ""; setNone(f.kind !== "pdf" && f.kind !== "image"); void thumbOf(f, () => !on).then((b) => { if (!on) return; if (b) setSrc(made = URL.createObjectURL(b)); else setNone(true); }).catch(() => { if (on) setNone(true); }); return () => { on = false; if (made) URL.revokeObjectURL(made); }; }, [f.id, f.at, f.ver, f.far, f.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <img src={src} alt="" draggable={false} data-shot /> : none ? <span className="bg-icon" aria-hidden><AppIcon n={icon} /><b dir="ltr">{f.name.match(/\.(\w{1,5})$/)?.[1].toUpperCase()}</b></span> : <span className="bg-wait" aria-hidden />;
}
/** The first lines, cut between paragraphs, so a formula or a code block is not cut in its middle. */
export function startOf(body: string, max = 700): string {
  const s = body.trim(); let out = "", open = false;
  for (const line of s.split("\n")) { const code = open; if (/^\s*(```|\$\$\s*$)/.test(line)) open = !open; out += `${code ? line : line.replace(/\[\[([^[\]]{1,80})\]\]/g, "$1")}\n`; if (out.length > max * 3) return out.slice(0, max); if (out.length >= max && !open) break; }
  return out.trimEnd();
}
