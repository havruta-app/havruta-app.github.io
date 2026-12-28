/** The linked summaries folders: which course each one belongs to, whether its files go to the phone, and reading them again. */
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV, setKV } from "../db/db";
import { courseName } from "../courses/prefs";
import { MAP_KEY, linkFolder, listSubfolders, matchCourse, unlinkFolder, updateLink, type CourseLike, type FolderLink } from "../notes/folderLink";
import { sendToPhone, useCloudFiles } from "../notes/toPhone";
import { CourseSelect } from "./CourseSelect";
import { useFolderState, useScan } from "./NotesFolderStatus";
import { Alert, Button, Select, formatDate } from "./ui";
import { AppIcon } from "./ui/AppIcons";

export function FolderLinks() {
  const { t, i18n } = useTranslation();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const cl = courses.map((c) => ({ ...c, alias: courseName(c) }));
  const { links, last, supported } = useFolderState();
  const cloud = useCloudFiles();
  const scan = useScan();
  const [err, setErr] = useState("");
  const add = async () => {
    setErr("");
    try { const l = await linkFolder(); await scan.run(l.id); }
    catch (e) { if ((e as DOMException).name !== "AbortError") setErr(t("notesApps.scanFailed")); }
  };
  const phone = async (l: FolderLink, on: boolean) => { await updateLink(l.id, { phone: on }); await sendToPhone(on); };
  const goes = (l: FolderLink) => l.phone ?? !!cloud?.on; // with the files, unless this folder was switched off
  if (!links) return null;
  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-slate-50 p-3">
      <div>
        <h3 className="text-sm font-semibold"><AppIcon n="folder" /> {t("notesApps.folderTitle")}</h3>
        <p className="mt-0.5 text-xs text-slate-600">{t("notesApps.folderText")}</p>
      </div>
      {!supported && !links.length && <Alert tone="info">{t("notesApps.unsupported")}</Alert>}
      {links.map((l) => (
        <section key={l.id} aria-label={l.name} data-folder-link className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-semibold" dir="auto"><AppIcon n="folder" /> {l.name}</span>
            <Button variant="subtle" className="!py-1 text-xs" disabled={scan.busy} onClick={() => void scan.run(l.id)}><AppIcon n="refresh" /> {scan.busy ? t("notesApps.scanning") : t("notesApps.scan")}</Button>
            <button type="button" className="act text-red-700" onClick={() => void unlinkFolder(l.id, confirm(t("notesApps.unlinkConfirm")))}>{t("notesApps.unlink")}</button>
          </div>
          {last?.locked?.includes(l.id) && <Alert tone="warn">{t("notesApps.permission")}</Alert>}
          {last?.failed?.includes(l.id) && <Alert tone="warn">{t("notesApps.cantRead")}</Alert>}
          <label className="flex flex-wrap items-center gap-2 text-sm">{t("notesApps.belongs")}
            <CourseSelect value={l.courseId ?? ""} none={t("notesApps.byName")} onPick={(v) => void updateLink(l.id, { courseId: v || undefined }).then(() => scan.run(l.id))} className="!w-auto min-w-0 max-w-full flex-1 !py-1 text-sm" /></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={goes(l)} onChange={(e) => void phone(l, e.target.checked)} /><span>{t("notesApps.phone")}
            <span className="block text-xs text-slate-500">{goes(l) && cloud && !cloud.connected ? <span className="text-amber-800">{t("notesApps.phoneNoCloud")}</span> : t("notesApps.phoneHint")}</span></span></label>
          {!l.courseId && <Subfolders link={l} courses={cl} at={last?.at ?? 0} />}
          {!l.courseId && !!last?.loose?.[l.id]?.length && <Alert tone="warn">{t("notesApps.unmatched", { list: last.loose[l.id].join(", ") })}</Alert>}
        </section>
      ))}
      {supported && <Button variant={links.length ? "subtle" : undefined} disabled={scan.busy} onClick={() => void add()}><AppIcon n={links.length ? "plus" : "folder"} /> {links.length ? t("notesApps.another") : t("notesApps.link")}</Button>}
      {!!links.length && !!last?.at && <p className="text-xs text-slate-500">{t("notesApps.lastScan", { at: formatDate(last.at, i18n.language) })}</p>}
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  );
}

/** Which course each subfolder belongs to: found by name, and can be changed. */
function Subfolders({ link, courses, at }: { link: FolderLink; courses: (CourseLike & { alias: string })[]; at: number }) {
  const { t } = useTranslation();
  const [subs, setSubs] = useState<string[]>([]);
  const map = useLiveQuery(() => getKV<Record<string, string>>(MAP_KEY, {}), []) ?? {};
  useEffect(() => { void listSubfolders(link).then(setSubs).catch(() => setSubs([])); }, [link.id, at]); // eslint-disable-line react-hooks/exhaustive-deps
  const setFor = (folder: string, courseId: string) => { const next = { ...map }; if (courseId) next[folder] = courseId; else delete next[folder]; return setKV(MAP_KEY, next); };
  if (!subs.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-start text-[11px] text-slate-500"><th className="py-1 text-start font-medium">{t("notesApps.subfolder")}</th><th className="py-1 text-start font-medium">{t("notesApps.course")}</th></tr></thead>
        <tbody>{subs.map((s) => { const auto = matchCourse(s, courses); return (
          <tr key={s} className="border-t border-slate-200">
            <td className="max-w-[12rem] truncate py-1.5 pe-2" dir="auto"><AppIcon n="folderOpen" /> {s}</td>
            <td className="py-1.5">
              <Select value={map[s] ?? ""} onChange={(e) => void setFor(s, e.target.value)} aria-label={t("notesApps.courseFor", { folder: s })} className="!py-1 text-xs">
                <option value="">{auto ? t("notesApps.auto", { name: courses.find((c) => c.id === auto)?.alias ?? "" }) : t("notesApps.noMatch")}</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.alias}</option>)}
                <option value="-">{t("notesApps.skip")}</option>
              </Select>
            </td>
          </tr>
        ); })}</tbody>
      </table>
    </div>
  );
}
