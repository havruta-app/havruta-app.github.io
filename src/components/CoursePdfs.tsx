/** The student's PDFs of a course, next to its materials: a new notebook, a file from the device, and what was written on before. */
import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { titleFromName } from "../notes/myFiles";
import type { Template } from "../pdf-studio/engine/model";
import { PaperPick } from "../pdf-studio/PaperPick";
import { fileHref, openStudio } from "../pdf-studio/open";
import { toast } from "./fx";
import { Modal } from "./Modal";
import { Button, Field, Input, formatDate } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const SHOW = 5;
export function CoursePdfs({ courseId, list = true }: { courseId: string; /** In "My summaries" the files are listed already. */ list?: boolean }) {
  const { t, i18n } = useTranslation(), input = useRef<HTMLInputElement>(null), [make, setMake] = useState(false), [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const files = useLiveQuery(async () => (list ? (await db.myFiles.where("courseId").equals(courseId).filter((f) => f.kind === "pdf").toArray()).map(({ id, name, edited, addedAt }) => ({ id, name, edited, at: edited ?? addedAt })).sort((a, b) => b.at - a.at) : []), [courseId, list]) ?? [];
  const pick = async (f: File) => {
    setBusy(true);
    try { const { addPdf } = await import("../pdf-studio/newBook"); openStudio(fileHref((await addPdf(courseId, f)).id)); }
    catch (e) { toast(t((e as Error).message === "TOO_BIG" ? "myNotes.tooBig" : "myNotes.failed", { name: f.name }), 5000); } finally { setBusy(false); }
  };
  return (
    <section data-course-pdfs aria-label={t("pdfst.mine")} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMake(true)} className="act"><AppIcon n="plus" /> {t("pdfst.newBook")}</button>
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="act"><AppIcon n="file" /> {t("pdfst.fromDevice")}</button>
        <input ref={input} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
      </div>
      {!!files.length && <ul className="grid gap-1 sm:grid-cols-2">{(all ? files : files.slice(0, SHOW)).map((f) => (
        <li key={f.id}><button type="button" onClick={() => openStudio(fileHref(f.id))} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-white px-3 text-start text-sm ring-1 ring-slate-200 hover:bg-slate-50">
          <AppIcon n="pencil" className="shrink-0 text-slate-500" /><span className="min-w-0 flex-1 truncate font-medium" dir="auto">{titleFromName(f.name)}</span><span className="shrink-0 text-xs text-slate-500">{formatDate(f.at, i18n.language)}</span></button></li>))}
        {files.length > SHOW && !all && <li><button type="button" onClick={() => setAll(true)} className="act min-h-11">{t("pdfst.showAll", { count: files.length })}</button></li>}
      </ul>}
      {make && <NewBook courseId={courseId} onClose={() => setMake(false)} />}
    </section>
  );
}
function NewBook({ courseId, onClose }: { courseId: string; onClose: () => void }) {
  const { t } = useTranslation(), [title, setTitle] = useState(""), [paper, setPaper] = useState<Template>("lined"), [busy, setBusy] = useState(false);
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
