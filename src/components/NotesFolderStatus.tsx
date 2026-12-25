/**
 * Where a course's notes stand: notes written here, files imported, and the linked notes folder
 * (linked or not, which folder is this course's, when it was last read). With a "read again" button.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { courseName } from "../courses/prefs";
import { LAST_KEY, folderLinkSupported, folderLinks, linkFolder, scanFolder, type FolderLink, type Last } from "../notes/folderLink";
import { sendToPhone, useCloudFiles } from "../notes/toPhone";
import { go } from "./hooks";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export function useFolderState() {
  const last = useLiveQuery(() => getKV<Last | null>(LAST_KEY, null), []);
  const links = useLiveQuery(() => folderLinks().catch(() => [] as FolderLink[]), []);
  return { supported: folderLinkSupported(), links, last: last ?? null };
}

/** Reading the linked folders again: all of them, or one. */
export function useScan() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const run = async (only?: string) => {
    setBusy(true);
    try {
      const courses = await db.courses.toArray();
      const r = await scanFolder(courses.map((c) => ({ ...c, alias: courseName(c) })), true, undefined, only);
      toast(r.locked.length ? t("notesStatus.permission") : r.failed.length ? t("notesStatus.scanFailed") : t("notesStatus.scanned", { added: r.added, updated: r.updated, removed: r.removed }), 5000);
    } catch { toast(t("notesStatus.scanFailed"), 5000); } finally { setBusy(false); }
  };
  return { busy, run };
}

/** Phones can't open a folder: how the files from the computer get here, and the one button that is missing. */
function FromComputer() {
  const { t } = useTranslation(), c = useCloudFiles();
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const act = "rounded-lg px-2 py-1 font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50";
  return (
    <span className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 text-slate-600" data-from-computer>
      <span className="min-w-0 flex-1 basis-60"><AppIcon n="cloud" /> {t(`notesStatus.phone.${!c.connected ? "noCloud" : c.on ? "on" : "off"}`)}</span>
      {!c.connected ? <button type="button" className={act} onClick={() => toSettings("set-cloud")}>{t("notesStatus.phone.connect")}</button>
        : !c.on && <button type="button" className={act} disabled={busy} onClick={() => { setBusy(true); void sendToPhone(true).finally(() => setBusy(false)); }}>{t("notesStatus.phone.turnOn")}</button>}
    </span>
  );
}

const toSettings = (part = "set-notesapps") => { sessionStorage.setItem("havruta.scrollTo", part); go("settings"); };

/** One line for a course. `compact` = inside a course card (no buttons). */
export function CourseNotesStatus({ courseId, compact = false }: { courseId: string; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const folder = useFolderState();
  const scan = useScan();
  const counts = useLiveQuery(async () => {
    const [notes, files] = await Promise.all([db.notes.where("courseId").equals(courseId).count(), db.myFiles.where("courseId").equals(courseId).toArray()]);
    const fromFolder = files.filter((f) => f.source === "folder");
    return { notes, imported: files.length - fromFolder.length, fromFolder: fromFolder.length, base: fromFolder.find((f) => f.base)?.base ?? "", links: [...new Set(fromFolder.map((f) => f.link ?? "main"))] };
  }, [courseId]);
  if (!counts) return null;
  const when = folder.last?.at ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(folder.last.at) : null;

  const all = folder.links ?? [], mine = all.filter((l) => l.courseId === courseId || counts.links.includes(l.id));
  const connect = async () => {
    try { const l = await linkFolder(courseId); await scan.run(l.id); } catch (e) { if ((e as DOMException).name !== "AbortError") toast(t("notesStatus.scanFailed"), 5000); }
  };
  let state: { tone: string; icon: string; text: string };
  if (!mine.length) state = { tone: "text-slate-500", icon: "folder", text: folder.supported ? (all.length ? t("notesStatus.noCourseFolder", { name: all.map((l) => l.name).join(", ") }) : t("notesStatus.notLinked")) : t("notesStatus.unsupported") };
  else state = { tone: "text-emerald-800", icon: "checkCircle", text: t("notesStatus.linked", { path: mine.map((l) => (l.courseId || !counts.base ? l.name : `${l.name}/${counts.base}`)).join(" + "), count: counts.fromFolder }) };

  const parts = [t("notesStatus.notes", { count: counts.notes }), counts.imported ? t("notesStatus.imported", { count: counts.imported }) : null].filter(Boolean).join(" · ");
  if (compact) return (
    <span className="block space-y-0.5 text-xs">
      <span className="block text-slate-500">{parts}</span>
      <span className={`block truncate ${state.tone}`} dir="auto"><AppIcon n={state.icon} /> {state.text}</span>
    </span>
  );
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs" role="status">
      <span className="text-slate-600">{parts}</span>
      {(folder.supported || mine.length > 0) && <span className={`min-w-0 ${state.tone}`} dir="auto"><AppIcon n={state.icon} /> {state.text}</span>}
      {mine.length > 0 && when && <span className="text-slate-500">{t("notesStatus.lastScan", { when })}</span>}
      <span className="ms-auto flex gap-1">
        {mine.length > 0 && <button type="button" onClick={() => void scan.run()} disabled={scan.busy} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-100 disabled:opacity-50">{scan.busy ? t("notesStatus.scanning") : `⟳ ${t("notesStatus.scan")}`}</button>}
        {folder.supported && !mine.length && <button type="button" onClick={() => void connect()} disabled={scan.busy} data-link-course-folder className="rounded-lg px-2 py-1 font-medium text-brand-700 hover:bg-brand-100">{t("notesStatus.linkCourse")}</button>}
        {folder.supported && all.length > 0 && <button type="button" onClick={() => toSettings()} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-100">{t("notesStatus.manage")}</button>}
      </span>
      {!folder.supported && <FromComputer />}
    </div>
  );
}

/** The whole-folder line for the notebooks page. */
export function FolderSummary() {
  const { t, i18n } = useTranslation();
  const folder = useFolderState();
  const scan = useScan();
  if (folder.links === undefined) return null;
  const linked = folder.links.length > 0;
  const when = folder.last?.at ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(folder.last.at) : null;
  const unmatched = folder.last?.unmatched ?? [];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 card rounded-2xl bg-white px-4 py-3 text-sm shadow-sm" role="status">
      <span className="font-medium"><AppIcon n="folder" /> {t("notesStatus.title")}</span>
      {linked
        ? <span className="text-emerald-800" dir="auto"><AppIcon n="checkCircle" /> {t("notesStatus.folderLinked", { name: folder.links.map((l) => l.name).join(", ") })}{when ? ` · ${t("notesStatus.lastScan", { when })}` : ""}</span>
        : folder.supported && <span className="text-slate-500">{t("notesStatus.notLinked")}</span>}
      {unmatched.length > 0 && <span className="text-amber-800" dir="auto"><AppIcon n="alert" /> {t("notesStatus.unmatched", { count: unmatched.length, list: unmatched.slice(0, 3).join(", ") })}</span>}
      <span className="ms-auto flex gap-1">
        {linked && <button type="button" onClick={() => void scan.run()} disabled={scan.busy} className="act disabled:opacity-50">{scan.busy ? t("notesStatus.scanning") : `⟳ ${t("notesStatus.scan")}`}</button>}
        {folder.supported && <button type="button" onClick={() => toSettings()} className="act">{linked ? t("notesStatus.manage") : t("notesStatus.link")}</button>}
      </span>
      {!folder.supported && <FromComputer />}
    </div>
  );
}
