/**
 * Course materials, section by section, in two views:
 * - normal (the default): like Moodle. Names wrap in full, folders start closed, files sit indented under them.
 * - compact: one line per item, for scanning many at once.
 * Long names never overlap: every text box can shrink (min-w-0) and breaks long words.
 */
import { usePane } from "../workspace/pane";
import { Suspense, lazy, useState, useEffect, useMemo, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import type { CourseSection } from "../db/db";
import { visibilityOf, type Visibility } from "../moodle/visibility";
import { db } from "../db/db";
import { clientFor, proxyUrl } from "../moodle/sync";
import { moodleHref, openStudio } from "../pdf-studio/open";
import { fromUrl } from "./hooks";
import { safeHref } from "../lib/safe";
import { courseName } from "../courses/prefs";
import { isDemo } from "../demo/mode";
import { MODULE_ICON, fileIcon } from "./look";
import { AppIcon } from "./ui/AppIcons";
import { toast } from "./fx";
import { Pill } from "./Tabs";
import { withDownload } from "../moodle/fileLinks";

const StudyStudio = lazy(() => import("./StudyStudio"));

export type MaterialsView = "normal" | "compact";
const VIEW_KEY = "havruta.materialsView";
export const savedView = (): MaterialsView => { try { return localStorage.getItem(VIEW_KEY) === "compact" ? "compact" : "normal"; } catch { return "normal"; } };

const stripHtml = (html: string) => new DOMParser().parseFromString(html || "", "text/html").body.textContent?.replace(/\s+/g, " ").trim() ?? "";
type Mod = CourseSection["modules"][number];
type File = NonNullable<Mod["files"]>[number];

const isPdf = (f: { filename?: string; fileurl: string }) => /\.pdf$/i.test(f.filename ?? decodeURIComponent(f.fileurl.split("?")[0]));

/**
 * Opens a file in a new tab. PDFs open to read: Moodle's "forcedownload" is taken off the address, and a PDF inside a
 * folder (which Moodle always sends as a download) is fetched and shown from memory, or downloads when that is not possible.
 */
export async function openFile(courseId: string, f: Pick<File, "fileurl"> & { filename?: string }, inFolder = false) {
  const pdf = isPdf(f);
  let tab: Window | null = null;
  if (isDemo() ? pdf : pdf && inFolder) {
    tab = window.open("", "_blank"); // now, while the click still allows it
    if (tab) tab.opener = null;
    try {
      const url = URL.createObjectURL(new Blob([await loadFile(courseId, f)], { type: "application/pdf" }));
      if (tab) tab.location.replace(url); else window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
      return;
    } catch { /* the same tab goes to the file's address instead */ }
  }
  const url = await addressOf(courseId, f.fileurl);
  if (!url) tab?.close();
  else if (tab) tab.location.replace(withDownload(url, false));
  else window.open(withDownload(url, false), "_blank", "noopener");
}
async function accountOf(courseId: string) {
  const course = await db.courses.get(courseId);
  return course && db.accounts.get(course.accountId);
}
async function addressOf(courseId: string, fileurl: string) {
  const acc = await accountOf(courseId);
  return acc && !isDemo() ? (await clientFor(acc)).fileUrl(fileurl) : null;
}
/** A PDF opens in the studio, where it can be read and written on; any other file in a tab of its own. */
export function openHere(courseId: string, f: Pick<File, "fileurl"> & { filename?: string }, inFolder = false) {
  if (isPdf(f)) openStudio(moodleHref(courseId, f.fileurl, f.filename ?? fromUrl(f.fileurl.split("?")[0].split("/").pop() ?? "PDF"))); else void openFile(courseId, f, inFolder);
}
/** Saves one file. Every ending is seen: the file, a message, or a button that opens Moodle's own download. */
async function downloadFile(courseId: string, f: File, t: (k: string) => string) {
  try {
    const m = await import("../moodle/fileDownload");
    if (isDemo()) return m.saveBytes(await (await import("../demo/pdf")).demoFile(f.filename, t("bulk.demoFile")), f.filename);
    const acc = await accountOf(courseId);
    if (!acc) throw new Error("NO_ACCOUNT");
    const client = await clientFor(acc);
    const r = await m.downloadOne(f, { load: await m.loaderFor(acc, client, await proxyUrl()), address: () => m.downloadAddress(acc, client, f.fileurl) });
    if (r === "saved") return;
    // A new tab is only allowed right after a click. When fetching took longer, the button is that click.
    if (navigator.userActivation?.isActive) m.openTab(r.address);
    else toast(t("materials.tapToDownload"), 15000, { label: t("materials.download"), run: () => m.openTab(r.address) });
  } catch (e) {
    const code = (e as Error).name === "AuthExpiredError" ? "expired" : (e as { code?: string }).code;
    toast(t(["expired", "missing", "moodle"].includes(code ?? "") ? `bulk.why.${code}` : "materials.downloadFailed"), 6000);
  }
}

export function ViewToggle({ view, onChange }: { view: MaterialsView; onChange: (v: MaterialsView) => void }) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t("materials.view")} className="seg w-fit text-xs">
      <Pill at={view} />
      {(["normal", "compact"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => { onChange(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ } }}
          className={`relative min-h-8 whitespace-nowrap rounded-lg px-3 font-medium transition ${view === v ? "text-slate-900" : "text-slate-500 hover:text-slate-900"}`}>
          {v === "normal" ? <><AppIcon n="menu" /> {t("materials.normal")}</> : <><AppIcon n="rows" /> {t("materials.compact")}</>}
        </button>
      ))}
    </div>
  );
}

/** Staff in staff view: what students see, as Moodle has it. Without `change` (most sites allow no such call) the eye opens the item in Moodle. */
export interface StaffEyes { change?: (moduleId: number, hide: boolean) => Promise<void>; moodleUrl: (moduleId?: number) => string }

export function Materials({ courseId, sections, view, doneCmids, eyes, onBulk }: {
  courseId: string; sections: CourseSection[]; view: MaterialsView; doneCmids: Set<number>;
  eyes?: StaffEyes; onBulk?: (sectionId: string) => void;
}) {
  const { t } = useTranslation();
  const pane = usePane();
  const compact = view === "compact";
  const root = useRef<HTMLDivElement>(null);
  const [studio, setStudio] = useState<File | null>(null);
  const name = useLiveQuery(async () => courseName(await db.courses.get(courseId)), [courseId]) ?? "";
  const source = useMemo(() => (studio ? { name: studio.filename, load: () => loadFile(courseId, studio) } : null), [studio, courseId]);
  // A link to one file (…&m=123): open its section, scroll to it and mark it for a moment.
  useEffect(() => {
    let timer = 0;
    const show = () => {
      const id = new URLSearchParams(pane.hash().split("?")[1]).get("m");
      const el = id && /^\d+$/.test(id) ? root.current?.querySelector<HTMLElement>(`[data-mod="${id}"]`) : null;
      if (!el) return;
      const box = el.closest("details"); if (box) box.open = true;
      el.scrollIntoView({ block: "center" });
      el.style.boxShadow = "0 0 0 2px var(--color-brand-600)";
      clearTimeout(timer); timer = window.setTimeout(() => { el.style.boxShadow = ""; }, 2500);
    };
    show();
    const off = pane.listen(show);
    return () => { clearTimeout(timer); off(); };
  }, []);
  return (
    <div ref={root} className={compact ? "space-y-2" : "space-y-3"}>
      {source && <Suspense fallback={null}><StudyStudio courseId={courseId} courseName={name} source={source} onClose={() => setStudio(null)} /></Suspense>}
      {sections.map((s, i) => (
        <details key={s.id} open={i < 4} className="group animate-fade-up card rounded-2xl bg-white shadow-sm" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
          <summary className={`flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden ${compact ? "px-3 py-2" : "p-4"}`}>
            <span className={`flex shrink-0 items-center justify-center rounded-lg text-sm font-bold ${compact ? "h-6 w-6 text-xs" : "h-8 w-8"}`} style={{ background: "var(--course-bg)", color: "var(--course-text)" }}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <h2 className={`break-words font-semibold ${compact ? "truncate text-sm" : ""}`}>{s.name}</h2>
              {!compact && s.summary && <p className="line-clamp-2 break-words text-xs leading-relaxed text-slate-500 group-open:line-clamp-none">{stripHtml(s.summary)}</p>}
            </div>
            {eyes && s.hidden && <span className="shrink-0 rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200"><AppIcon n="eyeOff" /> {t("materials.hiddenShort")}</span>}
            <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-500">{s.modules.length}</span>
            <span aria-hidden className="shrink-0 text-slate-400 transition group-open:rotate-180"><AppIcon n="chevron" /></span>
          </summary>
          {eyes && s.hidden && <p className="border-t border-slate-100 px-4 pt-2 text-xs text-amber-900">{t("materials.sectionHidden")} <a href={eyes.moodleUrl()} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">{t("materials.changeInMoodle")}</a></p>}
          {onBulk && s.modules.some((m) => m.modname !== "url" && m.files?.length) && (
            <div className="flex justify-end border-t border-slate-100 px-3 pt-2"><button type="button" onClick={() => onBulk(s.id)} aria-label={`${t("bulk.section")}: ${s.name}`} className="act"><AppIcon n="download" /> {t("bulk.section")}</button></div>
          )}
          <ul className={`${onBulk ? "" : "border-t border-slate-100"} ${compact ? "p-1.5" : "space-y-1 p-3"}`}>
            {s.modules.map((m) => <ModuleRow key={m.id} m={m} courseId={courseId} compact={compact} done={m.modname === "assign" && doneCmids.has(m.id)} eyes={eyes} vis={visibilityOf(m, s)} onStudio={setStudio} />)}
          </ul>
        </details>
      ))}
      {!sections.length && <p className="text-sm text-slate-500">{t("course.noMaterials")}</p>}
    </div>
  );
}

/** The file itself, for the split study screen and the syllabus scan (a sample PDF in demo mode). */
export async function loadFile(courseId: string, f: Pick<File, "fileurl">): Promise<Blob> {
  if (isDemo()) return (await import("../demo/pdf")).demoPdf();
  const acc = await accountOf(courseId);
  if (!acc) throw new Error("NO_ACCOUNT");
  return (await clientFor(acc)).file(f.fileurl);
}
function DownloadButton({ courseId, file }: { courseId: string; file: File }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const label = `${t(busy ? "materials.downloading" : "materials.download")}: ${file.filename}`;
  return <button type="button" disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); await downloadFile(courseId, file, t); setBusy(false); }} title={t("materials.download")} aria-label={label} className="min-h-8 shrink-0 rounded-lg px-1.5 text-sm text-slate-600 hover:bg-slate-100"><AppIcon n={busy ? "refresh" : "download"} className={busy ? "animate-spin" : undefined} /></button>;
}
function StudioButton({ file, onOpen }: { file: File; onOpen: (f: File) => void }) {
  const { t } = useTranslation();
  if (!/\.pdf$/i.test(file.filename)) return null;
  return <button type="button" onClick={() => onOpen(file)} title={t("studio.open")} aria-label={`${t("studio.open")}: ${file.filename}`} className="min-h-8 shrink-0 rounded-lg px-1.5 text-sm text-slate-600 hover:bg-slate-100"><AppIcon n="book" /></button>;
}

function ModuleRow({ m, courseId, compact, done, eyes, vis, onStudio }: { onStudio: (f: File) => void; m: Mod; courseId: string; compact: boolean; done: boolean; eyes?: StaffEyes; vis: Visibility }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const files = m.files ?? [];
  const isFolder = m.modname === "folder" || files.length > 1;
  const href = safeHref(m.url, { allowHttp: true });
  const single = !isFolder && files.length === 1 ? files[0] : null;
  const [open, setOpen] = useState(false);
  const name = <bdi className={`font-medium text-slate-800 ${compact ? "block truncate" : "break-words"}`}>{m.name}</bdi>;
  const title = single ? (
    <button type="button" onClick={() => openHere(courseId, single)} className={`min-w-0 text-start hover:text-brand-700 hover:underline ${compact ? "flex-1" : ""}`}>{name}</button>
  ) : isFolder ? (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`min-w-0 text-start hover:text-brand-700 ${compact ? "flex-1" : ""}`}>{name}</button>
  ) : href ? <a href={href} target="_blank" rel="noopener noreferrer" className={`min-w-0 hover:text-brand-700 hover:underline ${compact ? "flex-1" : ""}`}>{name}</a> : <span className={`min-w-0 ${compact ? "flex-1" : ""}`}>{name}</span>;
  const tag = eyes && vis !== "shown" ? <span className="shrink-0 rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200" title={t(`materials.vis.${vis}`)}><AppIcon n="eyeOff" /> {compact ? t(vis === "link" ? "materials.linkShort" : "materials.hiddenShort") : t(`materials.vis.${vis}`)}</span> : null;
  const eyeLabel = `${t(`materials.vis.${vis}`)}. ${eyes?.change ? t(vis === "shown" ? "materials.hide" : "materials.show") : t("materials.changeInMoodle")}`;
  const eyeCls = `flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg text-base hover:bg-slate-100 disabled:opacity-60 ${vis === "shown" ? "text-slate-500" : "text-amber-700"}`;
  return (
    <li data-mod={m.id} className={`${compact ? "rounded-lg hover:bg-slate-50" : "rounded-xl hover:bg-slate-50"} `}>
      <div className={`flex items-start gap-2.5 ${compact ? "px-2 py-1 text-sm" : "px-2 py-2 text-sm"}`}>
        <span aria-hidden className={`shrink-0 ${compact ? "text-base" : "text-lg leading-6"}`}>{isFolder ? (open ? <AppIcon n="folderOpen" /> : <AppIcon n="folder" />) : <AppIcon n={MODULE_ICON[m.modname] ?? "pin"} />}</span>
        <div className={`min-w-0 flex-1 ${compact ? "flex items-center gap-2" : ""}`}>
          {title}
          {compact ? (
            <span className="shrink-0 text-xs text-slate-400">{isFolder ? t("materials.files", { n: files.length }) : t(`mod.${m.modname}`, { defaultValue: m.modname })}</span>
          ) : (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>{t(`mod.${m.modname}`, { defaultValue: m.modname })}</span>
              {isFolder && <span>· {t("materials.files", { n: files.length })}</span>}
              {done && <span className="rounded-full bg-emerald-50 px-2 font-medium text-emerald-800 ring-1 ring-emerald-200"><AppIcon n="check" /> {t("assign.statusName.submitted")}</span>}
              {tag}
            </div>
          )}
          {!compact && m.restriction && <p className="mt-1 break-words text-xs text-amber-800"><AppIcon n="lock" /> {stripHtml(m.restriction)}</p>}
          {!compact && m.description && <p className="mt-1 line-clamp-3 break-words text-xs leading-relaxed text-slate-500">{stripHtml(m.description)}</p>}
        </div>
        {compact && tag}
        {compact && done && <span className="shrink-0 text-xs font-medium text-emerald-700" title={t("assign.statusName.submitted")}><AppIcon n="check" /></span>}
        {single && m.modname !== "url" && <DownloadButton courseId={courseId} file={single} />}
        {single && <StudioButton file={single} onOpen={onStudio} />}
        {eyes && vis !== "section" && (eyes.change ? (
          <button type="button" disabled={busy} title={eyeLabel} aria-label={`${m.name}: ${eyeLabel}`}
            onClick={async () => { setBusy(true); try { await eyes.change!(m.id, vis === "shown"); } finally { setBusy(false); } }} className={eyeCls}><AppIcon n={busy ? "refresh" : vis === "shown" ? "eye" : "eyeOff"} className={busy ? "animate-spin" : undefined} /></button>
        ) : <a href={eyes.moodleUrl(m.id)} target="_blank" rel="noopener noreferrer" title={eyeLabel} aria-label={`${m.name}: ${eyeLabel}`} className={eyeCls}><AppIcon n={vis === "shown" ? "eye" : "eyeOff"} /></a>)}
        {isFolder && (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? t("materials.closeFolder") : t("materials.openFolder")}
            className="shrink-0 rounded-md px-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"><span aria-hidden className={`inline-block transition ${open ? "rotate-180" : ""}`}><AppIcon n="chevron" /></span></button>
        )}
      </div>
      {isFolder && open && (
        <ul className={`mb-1 space-y-0.5 border-s-2 border-slate-100 ${compact ? "ms-5 ps-2" : "ms-6 ps-3"}`}>
          {files.map((f) => (
            <li key={f.fileurl} className="flex items-start">
              <button type="button" onClick={() => openHere(courseId, f, m.modname === "folder")} className="flex flex-1 min-w-0 items-start gap-2 rounded-lg px-2 py-1 text-start text-xs text-slate-700 hover:bg-slate-100 hover:text-brand-700">
                <span aria-hidden className="shrink-0"><AppIcon n={fileIcon(f.filename)} /></span>
                <bdi className={`min-w-0 ${compact ? "truncate" : "break-all"}`}>{f.filename}</bdi>
              </button>
              <DownloadButton courseId={courseId} file={f} />
              <StudioButton file={f} onOpen={onStudio} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
