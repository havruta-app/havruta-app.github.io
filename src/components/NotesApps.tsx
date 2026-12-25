import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV, setKV } from "../db/db";
import { courseName } from "../courses/prefs";
import { LAST_KEY, MAP_KEY, folderLinkSupported, linkFolder, linkedFolderName, listSubfolders, matchCourse, scanFolder, unlinkFolder, type ScanResult } from "../notes/folderLink";
import { Alert, Button, Card, Select, formatDate } from "./ui";
import { toast } from "./fx";
import { NotesGuides } from "./NotesGuides";
import { AppIcon } from "./ui/AppIcons";

/** Settings → "Notes apps": a linked summaries folder mapped to courses, and the setup guides. */
export function NotesAppsCard() {
  const { t, i18n } = useTranslation();
  const courses = useLiveQuery(() => db.courses.toArray(), []) ?? [];
  const count = useLiveQuery(() => db.myFiles.count(), []) ?? 0;
  const [name, setName] = useState<string | null>(null);
  const [subs, setSubs] = useState<string[] | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [last, setLast] = useState<(ScanResult & { at: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const supported = folderLinkSupported();

  useEffect(() => {
    void linkedFolderName().then(setName);
    void getKV<Record<string, string>>(MAP_KEY, {}).then(setMap);
    void getKV<(ScanResult & { at: number }) | null>(LAST_KEY, null).then(setLast);
  }, []);
  useEffect(() => { if (name) void listSubfolders(false).then(setSubs).catch(() => setSubs(null)); }, [name]);

  const msg = (e: unknown) => {
    const m = e instanceof Error ? e.message : "";
    return m === "FOLDER_PERMISSION" ? t("notesApps.permission") : m === "FOLDER_UNSUPPORTED" ? t("notesApps.unsupported") : t("notesApps.scanFailed");
  };

  async function link() {
    setErr("");
    try { const n = await linkFolder(); setName(n); setSubs(await listSubfolders(true)); await scan(); }
    catch (e) { if ((e as DOMException).name !== "AbortError") setErr(msg(e)); }
  }
  async function scan() {
    setBusy(true); setErr("");
    try {
      const r = await scanFolder(courses.map((c) => ({ ...c, alias: courseName(c) })), true);
      setLast({ ...r, at: Date.now() });
      setSubs(await listSubfolders(false));
      toast(t("notesApps.scanned", { added: r.added, updated: r.updated, removed: r.removed }));
    } catch (e) { setErr(msg(e)); }
    finally { setBusy(false); }
  }
  async function setFor(folder: string, courseId: string) {
    const next = { ...map };
    if (courseId) next[folder] = courseId; else delete next[folder];
    setMap(next);
    await setKV(MAP_KEY, next);
  }
  async function unlink() {
    const remove = confirm(t("notesApps.unlinkConfirm"));
    await unlinkFolder(remove);
    setName(null); setSubs(null); setLast(null);
  }

  const cl = courses.map((c) => ({ ...c, alias: courseName(c) }));
  return (
    <Card>
      <h2 className="text-lg font-bold"><AppIcon n="download" /> {t("notesApps.title")}</h2>
      <p className="mt-1 text-sm text-slate-600">{t("notesApps.intro")}</p>
      <p className="mt-1 text-sm text-slate-600">{t("notesApps.notion")}</p>

      <div className="mt-3 rounded-2xl bg-slate-50 p-3">
        <h3 className="text-sm font-semibold"><AppIcon n="folder" /> {t("notesApps.folderTitle")}</h3>
        <p className="mt-0.5 text-xs text-slate-600">{t("notesApps.folderText")}</p>
        {!supported && !name ? <div className="mt-2"><Alert tone="info">{t("notesApps.unsupported")}</Alert></div> : !name ? (
          <Button className="mt-2" onClick={() => void link()}><AppIcon n="folder" /> {t("notesApps.link")}</Button>
        ) : (
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-slate-200" dir="auto"><AppIcon n="folder" /> {name}</span>
              <Button variant="subtle" className="!py-1 text-xs" disabled={busy} onClick={() => void scan()}><AppIcon n="refresh" /> {busy ? t("notesApps.scanning") : t("notesApps.scan")}</Button>
              <button type="button" onClick={() => void unlink()} className="text-xs text-red-700 hover:underline">{t("notesApps.unlink")}</button>
            </div>
            {last && <p className="text-xs text-slate-500">{t("notesApps.lastScan", { at: formatDate(last.at, i18n.language), n: count })}</p>}
            {!!subs?.length && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-start text-[11px] text-slate-500"><th className="py-1 text-start font-medium">{t("notesApps.subfolder")}</th><th className="py-1 text-start font-medium">{t("notesApps.course")}</th></tr></thead>
                  <tbody>
                    {subs.map((s) => {
                      const auto = matchCourse(s, cl);
                      return (
                        <tr key={s} className="border-t border-slate-200">
                          <td className="max-w-[12rem] truncate py-1.5 pe-2" dir="auto"><AppIcon n="folderOpen" /> {s}</td>
                          <td className="py-1.5">
                            <Select value={map[s] ?? ""} onChange={(e) => void setFor(s, e.target.value)} aria-label={t("notesApps.courseFor", { folder: s })} className="!py-1 text-xs">
                              <option value="">{auto ? t("notesApps.auto", { name: cl.find((c) => c.id === auto)?.alias ?? "" }) : t("notesApps.noMatch")}</option>
                              {cl.map((c) => <option key={c.id} value={c.id}>{c.alias}</option>)}
                              <option value="-">{t("notesApps.skip")}</option>
                            </Select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!!last?.unmatched.length && <Alert tone="warn">{t("notesApps.unmatched", { list: last.unmatched.join(", ") })}</Alert>}
          </div>
        )}
        {err && <div className="mt-2"><Alert tone="error">{err}</Alert></div>}
      </div>

      <h3 className="mb-2 mt-4 text-sm font-semibold">{t("notesApps.guides")}</h3>
      <NotesGuides />
      <p className="mt-2 text-[11px] text-slate-500"><AppIcon n="lock" /> {t("myNotes.privacy")}</p>
    </Card>
  );
}
