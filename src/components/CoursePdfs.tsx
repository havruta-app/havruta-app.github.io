/** The student's PDFs of a course, next to its materials: a new notebook, a file from the device, and what was written on before. */
import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db, getKV } from "../db/db";
import { connectDisk, diskSupported, getDisk, runDisk } from "../notes/disk";
import type { DiskPdf } from "../pdf-studio/disk";
import { titleFromName } from "../notes/myFiles";
import type { Look } from "../pdf-studio/engine/model";
import { PaperPick } from "../pdf-studio/PaperPick";
import { fileHref, openStudio } from "../pdf-studio/open";
import { toast } from "./fx";
import { Modal } from "./Modal";
import { Button, Field, Input, formatDate } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const SHOW = 5, canPick = () => "showOpenFilePicker" in window;
export function CoursePdfs({ courseId, list = true }: { courseId: string; /** In "My summaries" the files are listed already. */ list?: boolean }) {
  const { t, i18n } = useTranslation(), input = useRef<HTMLInputElement>(null), [make, setMake] = useState(false), [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const files = useLiveQuery(async () => (list ? (await db.myFiles.where("courseId").equals(courseId).filter((f) => f.kind === "pdf").toArray()).map(({ id, name, edited, addedAt }) => ({ id, name, edited, at: edited ?? addedAt })).sort((a, b) => b.at - a.at) : []), [courseId, list]) ?? [];
  const disk = useLiveQuery(() => getDisk().catch(() => null), []), [found, setFound] = useState<DiskPdf[] | null>(null), [locked, setLocked] = useState(false), computer = diskSupported();
  const cloud = useLiveQuery(() => getKV<boolean>("settings.syncPdfs", false), [], false), sent = useLiveQuery(async () => (cloud ? await getKV<{ at: number } | null>("cloud.pdfs.state", null) : null), [cloud], null);
  // What the folder holds: when the screen opens, when coming back from another program, and after a copy was made here.
  useEffect(() => {
    if (!disk) { setFound(null); return; } let on = true;
    const look = async () => { try { const m = await import("../pdf-studio/disk"), l = await m.listDisk(courseId); if (!on) return; setLocked(!l); setFound(l); if (l) await m.writeWaiting(); } catch { if (on) setFound([]); } };
    const seen = () => { if (document.visibilityState === "visible") void look(); };
    void look(); document.addEventListener("visibilitychange", seen); return () => { on = false; document.removeEventListener("visibilitychange", seen); };
  }, [disk, courseId, files.length]);
  const attempt = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { if ((e as DOMException).name !== "AbortError") toast(t("pdfst.folderFailed"), 6000); } finally { setBusy(false); } };
  const connect = () => attempt(async () => { await connectDisk(); void runDisk().catch(() => {}); const n = await (await import("../pdf-studio/disk")).writeWaiting(true); toast(n ? t("pdfst.written", { count: n }) : t("pdfst.connected")); });
  const allow = () => attempt(async () => { const m = await import("../pdf-studio/disk"), d = await getDisk(); if (d && (await m.allowed(d.handle, true))) { setLocked(false); setFound(await m.listDisk(courseId)); await m.writeWaiting(); void runDisk().catch(() => {}); } });
  const fromDevice = () => { if (!canPick()) input.current?.click(); else void attempt(async () => openStudio(fileHref(await (await import("../pdf-studio/disk")).pickPdf(courseId)))); };
  const pick = async (f: File) => {
    setBusy(true);
    try { const { addPdf } = await import("../pdf-studio/newBook"); openStudio(fileHref((await addPdf(courseId, f)).id)); }
    catch (e) { toast(t((e as Error).message === "TOO_BIG" ? "myNotes.tooBig" : "myNotes.failed", { name: f.name }), 5000); } finally { setBusy(false); }
  };
  return (
    <section data-course-pdfs aria-label={t("pdfst.mine")} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMake(true)} className="act"><AppIcon n="plus" /> {t("pdfst.newBook")}</button>
        <button type="button" disabled={busy} onClick={fromDevice} className="act"><AppIcon n="file" /> {t("pdfst.fromDevice")}</button>
        <input ref={input} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
        {computer && disk === null && <button type="button" disabled={busy} onClick={() => void connect()} title={t("pdfst.connectHelp")} className="act"><AppIcon n="folder" /> {t("pdfst.connect")}</button>}
        {disk && locked && <button type="button" disabled={busy} onClick={() => void allow()} className="act"><AppIcon n="folder" /> {t("pdfst.openFolder", { name: disk.name })}</button>}
      </div>
      {!computer && list && <p className="text-xs text-slate-500">{t(cloud ? "pdfst.phoneCloud" : "pdfst.phoneHint")}</p>}
      {cloud && sent && list && <p className="text-xs text-slate-500">{t("pdfst.cloudAt", { date: formatDate(sent.at, i18n.language) })}</p>}
      {!!files.length && <ul className="grid gap-1 sm:grid-cols-2">{(all ? files : files.slice(0, SHOW)).map((f) => (
        <li key={f.id}><button type="button" onClick={() => openStudio(fileHref(f.id))} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-white px-3 text-start text-sm ring-1 ring-slate-200 hover:bg-slate-50">
          <AppIcon n="pencil" className="shrink-0 text-slate-500" /><span className="min-w-0 flex-1 truncate font-medium" dir="auto">{titleFromName(f.name)}</span><span className="shrink-0 text-xs text-slate-500">{formatDate(f.at, i18n.language)}</span></button></li>))}
        {files.length > SHOW && !all && <li><button type="button" onClick={() => setAll(true)} className="act min-h-11">{t("pdfst.showAll", { count: files.length })}</button></li>}
      </ul>}
      {!!found?.length && disk && <details open={list || undefined} className="rounded-xl bg-slate-50 p-2 ring-1 ring-slate-200">
        <summary className="flex min-h-9 cursor-pointer items-center gap-2 px-1 text-sm font-medium"><AppIcon n="folderOpen" /> {t("pdfst.inFolder", { name: disk.name, count: found.length })}</summary>
        <ul className="max-h-[60dvh] space-y-1 overflow-y-auto pt-1">{found.map((x) => <li key={x.path}><button type="button" disabled={busy} title={x.path} onClick={() => void attempt(async () => openStudio(fileHref(await (await import("../pdf-studio/disk")).openFromDisk(x))))} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-white px-3 text-start text-sm ring-1 ring-slate-200 hover:bg-slate-50">
          <AppIcon n="file" className="shrink-0 text-slate-500" /><span className="min-w-0 flex-1 truncate font-medium" dir="auto">{titleFromName(x.name)}</span><span className="shrink-0 text-xs text-slate-500">{formatDate(x.mod, i18n.language)}</span></button></li>)}</ul>
      </details>}
      {make && <NewBook courseId={courseId} onClose={() => setMake(false)} />}
    </section>
  );
}
function NewBook({ courseId, onClose }: { courseId: string; onClose: () => void }) {
  const { t } = useTranslation(), [title, setTitle] = useState(""), [paper, setPaper] = useState<Look>({ tpl: "lined" }), [busy, setBusy] = useState(false);
  return (
    <Modal wide onClose={onClose} title={<><AppIcon n="notebook" /> {t("pdfst.newBook")}</>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (busy) return; setBusy(true); void import("../pdf-studio/newBook").then((m) => m.newNotebook(courseId, title || t("pdfst.bookName"), paper)).then((id) => { onClose(); openStudio(fileHref(id)); }).catch(() => { setBusy(false); toast(t("pdfst.saveFailed"), 5000); }); }}>
        <Field label={t("pdfst.bookTitle")}><Input autoFocus dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("pdfst.bookName")} maxLength={120} /></Field>
        <PaperPick v={paper} on={setPaper} />
        <Button type="submit" disabled={busy}>{t("pdfst.createBook")}</Button>
      </form>
    </Modal>
  );
}
