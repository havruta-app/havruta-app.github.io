/**
 * Where a course's notes stand: notes written here, files imported, and the linked notes folder
 * (linked or not, which folder is this course's, when it was last read). With a "read again" button.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { courseName } from "../courses/prefs";
import { LAST_KEY, folderLinkSupported, linkedFolderName, scanFolder, type ScanResult } from "../notes/folderLink";
import { go } from "./hooks";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

type Last = (ScanResult & { at: number }) | null;

export function useFolderState() {
  const [name, setName] = useState<string | null | undefined>(undefined);
  const last = useLiveQuery(() => getKV<Last>(LAST_KEY, null), []);
  useEffect(() => { void linkedFolderName().then(setName).catch(() => setName(null)); }, [last]);
  return { supported: folderLinkSupported(), name, last: last ?? null };
}

export function useScan() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const courses = await db.courses.toArray();
      const r = await scanFolder(courses.map((c) => ({ ...c, alias: courseName(c) })), true);
      toast(t("notesStatus.scanned", { added: r.added, updated: r.updated, removed: r.removed }), 4000);
    } catch (e) {
      toast((e as Error).message === "FOLDER_PERMISSION" ? t("notesStatus.permission") : t("notesStatus.scanFailed"), 5000);
    } finally { setBusy(false); }
  };
  return { busy, run };
}

const toSettings = () => { sessionStorage.setItem("havruta.scrollTo", "set-notesapps"); go("settings"); };

/** One line for a course. `compact` = inside a course card (no buttons). */
export function CourseNotesStatus({ courseId, compact = false }: { courseId: string; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const folder = useFolderState();
  const scan = useScan();
  const counts = useLiveQuery(async () => {
    const [notes, files] = await Promise.all([db.notes.where("courseId").equals(courseId).count(), db.myFiles.where("courseId").equals(courseId).toArray()]);
    const fromFolder = files.filter((f) => f.source === "folder");
    return { notes, imported: files.length - fromFolder.length, fromFolder: fromFolder.length, base: fromFolder.find((f) => f.base)?.base ?? (fromFolder[0]?.path?.split("/")[0] ?? null) };
  }, [courseId]);
  if (!counts) return null;
  const when = folder.last?.at ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(folder.last.at) : null;

  let state: { tone: string; icon: string; text: string };
  if (!folder.name) state = { tone: "text-slate-500", icon: "folder", text: folder.supported ? t("notesStatus.notLinked") : t("notesStatus.unsupported") };
  else if (!counts.fromFolder) state = { tone: "text-amber-800", icon: "alert", text: t("notesStatus.noCourseFolder", { name: folder.name }) };
  else state = { tone: "text-emerald-800", icon: "checkCircle", text: t("notesStatus.linked", { path: `${folder.name}/${counts.base ?? ""}`, count: counts.fromFolder }) };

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
      <span className={`min-w-0 ${state.tone}`} dir="auto"><AppIcon n={state.icon} /> {state.text}</span>
      {folder.name && when && <span className="text-slate-500">{t("notesStatus.lastScan", { when })}</span>}
      <span className="ms-auto flex gap-1">
        {folder.name && <button type="button" onClick={() => void scan.run()} disabled={scan.busy} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-100 disabled:opacity-50">{scan.busy ? t("notesStatus.scanning") : `⟳ ${t("notesStatus.scan")}`}</button>}
        {folder.supported && <button type="button" onClick={toSettings} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-100">{folder.name ? t("notesStatus.manage") : t("notesStatus.link")}</button>}
      </span>
    </div>
  );
}

/** The whole-folder line for the notebooks page. */
export function FolderSummary() {
  const { t, i18n } = useTranslation();
  const folder = useFolderState();
  const scan = useScan();
  if (folder.name === undefined) return null;
  const when = folder.last?.at ? new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(folder.last.at) : null;
  const unmatched = folder.last?.unmatched ?? [];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm" role="status">
      <span className="font-medium"><AppIcon n="folder" /> {t("notesStatus.title")}</span>
      {folder.name
        ? <span className="text-emerald-800" dir="auto"><AppIcon n="checkCircle" /> {t("notesStatus.folderLinked", { name: folder.name })}{when ? ` · ${t("notesStatus.lastScan", { when })}` : ""}</span>
        : <span className="text-slate-500">{folder.supported ? t("notesStatus.notLinked") : t("notesStatus.unsupported")}</span>}
      {unmatched.length > 0 && <span className="text-amber-800" dir="auto"><AppIcon n="alert" /> {t("notesStatus.unmatched", { count: unmatched.length, list: unmatched.slice(0, 3).join(", ") })}</span>}
      <span className="ms-auto flex gap-1">
        {folder.name && <button type="button" onClick={() => void scan.run()} disabled={scan.busy} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50 disabled:opacity-50">{scan.busy ? t("notesStatus.scanning") : `⟳ ${t("notesStatus.scan")}`}</button>}
        {folder.supported && <button type="button" onClick={toSettings} className="rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50">{folder.name ? t("notesStatus.manage") : t("notesStatus.link")}</button>}
      </span>
    </div>
  );
}
