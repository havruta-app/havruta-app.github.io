import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { ACCEPT, KIND_ICON, matches, supported, titleFromName, type MyFile } from "../notes/myFiles";
import { fileHref, openStudio } from "../pdf-studio/open";
import { go } from "./hooks";
import { Button, Input } from "./ui";
import { toast } from "./fx";
import { Markdown } from "./Markdown";
import { SafeHtml } from "./SafeHtml";
import { CoursePdfs } from "./CoursePdfs";
import { NotesGuides } from "./NotesGuides";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const PdfPane = lazy(() => import("./PdfPane").then((m) => ({ default: m.PdfPane })));
const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A course's "My notes": summaries brought from notes apps, kept on this device. */
export function MyNotes({ courseId, onToNote }: { courseId: string; onToNote: (title: string, body: string) => void }) {
  const { t } = useTranslation();
  const files = useLiveQuery(() => db.myFiles.where("courseId").equals(courseId).toArray(), [courseId]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const [drag, setDrag] = useState(false);
  const [guides, setGuides] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => (files ?? []).filter((f) => matches(f, q)).sort((a, b) => b.addedAt - a.addedAt), [files, q]);
  // Folder files keep their subfolders (Lectures, Homework…), in natural name order; imported files come first.
  const groups = useMemo(() => {
    const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const m = new Map<string, MyFile[]>();
    for (const f of shown) { const k = f.source === "folder" || f.dir ? (f.dir ?? "") : "\u0000"; (m.get(k) ?? m.set(k, []).get(k)!).push(f); }
    for (const [k, v] of m) if (k !== "\u0000") v.sort((a, b) => coll.compare(a.name, b.name));
    return [...m].sort(([a], [b]) => (a === "\u0000" ? -1 : b === "\u0000" ? 1 : a === "" ? -1 : b === "" ? 1 : coll.compare(a, b)));
  }, [shown]);
  const base = (files ?? []).find((f) => f.source === "folder" && f.base)?.base;
  const current = shown.find((f) => f.id === sel) ?? (files ?? []).find((f) => f.id === sel) ?? null;

  async function add(list: FileList | File[]) {
    const arr = [...list];
    const ok = arr.filter((f) => supported(f.name));
    if (ok.length < arr.length) toast(t("myNotes.skipped", { n: arr.length - ok.length, count: arr.length - ok.length }));
    if (!ok.length) return;
    setBusy(ok.length);
    const { toMyFile, TooBig } = await import("../notes/importFiles");
    let added = 0; let last: MyFile | null = null;
    for (const f of ok) {
      try { last = await toMyFile(f, courseId); await db.myFiles.put(last); added++; }
      catch (e) { toast(e instanceof TooBig ? t("myNotes.tooBig", { name: f.name }) : t("myNotes.failed", { name: f.name }), 4000); }
      setBusy((b) => b - 1);
    }
    setBusy(0);
    if (added) { toast(t("myNotes.added", { n: added, count: added })); if (last) setSel(last.id); }
  }

  async function remove(f: MyFile) {
    if (!confirm(t("myNotes.confirmDelete", { name: f.name }))) return;
    await db.myFiles.delete(f.id); void import("../notes/disk").then((m) => m.diskSoon("", 60));
    setSel(null);
    toast(f.source === "folder" ? t("myNotes.deletedFolder") : t("myNotes.deleted"));
  }

  if (files === undefined) return <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />;

  return (
    <div className="space-y-3"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void add(e.dataTransfer.files); }}>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => input.current?.click()} disabled={busy > 0} data-tour="mynotes-import"><AppIcon n="download" /> {busy ? t("myNotes.importing", { n: busy }) : t("myNotes.import")}</Button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { if (e.target.files) void add(e.target.files); e.target.value = ""; }} />
        <button type="button" onClick={() => setGuides((g) => !g)} aria-expanded={guides} className="act"><AppIcon n="help" /> {t("myNotes.how")}</button>
        <button type="button" onClick={() => { sessionStorage.setItem("havruta.scrollTo", "set-notesapps"); go("settings"); }} className="act"><AppIcon n="folder" /> {t("myNotes.linkFolder")}</button>
        {!!files.length && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("myNotes.search")} aria-label={t("myNotes.search")} className="!w-auto min-w-0 flex-1 sm:max-w-xs" />}
      </div>
      <CoursePdfs courseId={courseId} list={false} />
      {guides && <NotesGuides />}

      {!files.length ? (
        <button type="button" onClick={() => input.current?.click()}
          className={`flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${drag ? "border-brand-400 bg-brand-50" : "border-slate-300 hover:border-brand-300 hover:bg-slate-50"}`}>
          <IconBadge n="download" tone="sky" size={56} />
          <span className="font-medium">{t("myNotes.emptyTitle")}</span>
          <span className="max-w-md text-xs text-slate-500">{t("myNotes.emptyText")}</span>
        </button>
      ) : (
        <div className={`grid gap-3 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] ${drag ? "rounded-2xl ring-2 ring-brand-300" : ""}`}>
          <ul className="max-h-[60dvh] min-w-0 space-y-1 overflow-y-auto" aria-label={t("myNotes.title")}>
            {base && <li className="truncate px-1 text-xs text-slate-500" dir="auto"><AppIcon n="folder" /> {base}</li>}
            {groups.map(([dir, list]) => (
              <li key={dir}>
                {dir !== "\u0000" && dir !== "" ? (
                  <details open>
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">
                      <AppIcon n="folderOpen" /> <span className="min-w-0 flex-1 truncate" dir="auto">{dir.split("/").join(" / ")}</span> <span className="text-slate-400">{list.length}</span>
                    </summary>
                    <ul className="mt-1 space-y-1 ps-3">{list.map(row)}</ul>
                  </details>
                ) : (
                  <ul className="space-y-1">
                    {dir === "" && groups.length > 1 && <li className="px-2 pt-1 text-xs font-semibold text-slate-600"><AppIcon n="folderOpen" /> {t("myNotes.topFolder")}</li>}
                    {list.map(row)}
                  </ul>
                )}
              </li>
            ))}
            {!shown.length && <li className="p-3 text-center text-xs text-slate-500">{t("myNotes.noMatch")}</li>}
          </ul>
          {current ? <Viewer key={current.id} f={current} onDelete={() => void remove(current)} onToNote={onToNote} /> : <p className="hidden rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500 lg:block">{t("myNotes.pick")}</p>}
        </div>
      )}
      <p className="text-[11px] text-slate-500"><AppIcon n="lock" /> {t("myNotes.privacy")}</p>
      <span className="sr-only" aria-live="polite">{busy ? t("myNotes.importing", { n: busy }) : ""}</span>
    </div>
  );

  function row(f: MyFile) {
    return (
              <li key={f.id}>
                <button type="button" onClick={() => setSel(f.id)} aria-current={f.id === current?.id ? "true" : undefined}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-sm ${f.id === current?.id ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200 hover:bg-slate-50"}`}>
                  <span aria-hidden><AppIcon n={KIND_ICON[f.kind]} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium" dir="auto">{titleFromName(f.name)}</span>
                    <span className={`block truncate text-[11px] ${f.id === current?.id ? "text-white/80" : "text-slate-500"}`}><bdi dir="ltr">{fmtSize(f.size)}</bdi>{f.source === "folder" ? <>{" "}· <AppIcon n="folder" /> {t("myNotes.fromFolder")}</> : ""}</span>
                  </span>
                </button>
              </li>
    );
  }
}

function useUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function Viewer({ f, onDelete, onToNote }: { f: MyFile; onDelete: () => void; onToNote: (title: string, body: string) => void }) {
  const { t } = useTranslation();
  const url = useUrl(f.blob);
  const [raw, setRaw] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => { if (f.kind === "markdown" || f.kind === "text" || f.kind === "html") void f.blob.text().then(setRaw); }, [f]);
  const textual = f.kind === "markdown" || f.kind === "text" || f.kind === "html" || ((f.kind === "sdocx" || f.kind === "office") && !!f.text);
  const code = f.kind === "text" && !/\.(txt|csv)$/i.test(f.name);
  const cannotShow = f.kind === "other" || (f.kind === "image" && imgFailed) || (f.kind === "office" && !f.text);
  const noteBody = f.kind === "markdown" || f.kind === "text" ? (raw ?? "") : (f.text ?? "");

  return (
    <section className="min-w-0 space-y-2" aria-label={f.name}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-lg font-bold" dir="auto">{titleFromName(f.name)}</h3>
        {f.kind === "pdf" && <Button onClick={() => openStudio(fileHref(f.id))} data-testid="open-pdf-studio"><AppIcon n="pencil" /> {t("pdfst.openHere")}</Button>}
        {url && <a href={url} download={f.name} className="act"><AppIcon n="download" /> {t("myNotes.download")}</a>}
        {url && (f.kind === "pdf" || f.kind === "image") && <a href={url} target="_blank" rel="noopener" className="act"><AppIcon n="external" /> {t("myNotes.openTab")}</a>}
        {textual && <button type="button" onClick={() => onToNote(titleFromName(f.name), noteBody)} className="act"><AppIcon n="notebook" /> {t("myNotes.toNote")}</button>}
        <button type="button" onClick={onDelete} className="rounded-lg px-2 py-1 text-sm text-red-700 hover:bg-red-50"><AppIcon n="trash" /> {t("myNotes.delete")}</button>
      </div>
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        {f.kind === "pdf" && <div className="h-[70dvh]"><Suspense fallback={<div className="h-full animate-pulse bg-slate-100" />}><PdfPane blob={f.blob} actions={[]} /></Suspense></div>}
        {f.kind === "image" && url && !imgFailed && <img src={url} alt={f.name} onError={() => setImgFailed(true)} className="mx-auto max-h-[75dvh] w-auto max-w-full object-contain" />}
        {f.kind === "office" && f.text && <pre className="max-h-[70dvh] overflow-auto whitespace-pre-wrap p-4 font-sans text-sm" dir="auto"><span className="mb-2 block text-xs text-slate-500">{t("myNotes.officeText")}</span>{f.text}</pre>}
        {cannotShow && url && (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm">
            <IconBadge n={KIND_ICON[f.kind]} tone="sky" size={56} />
            <p className="font-medium" dir="auto">{f.name}</p>
            <p className="max-w-sm text-slate-600">{t("myNotes.cannotShow")}</p>
            <a href={url} download={f.name} className="rounded-lg bg-brand-700 px-3 py-1.5 font-medium text-white hover:bg-brand-800"><AppIcon n="download" /> {t("myNotes.download")}</a>
          </div>
        )}
        {f.kind === "markdown" && raw !== null && <div className="p-4" dir="auto"><Markdown text={raw} /></div>}
        {f.kind === "text" && raw !== null && <pre className={`max-h-[70dvh] overflow-auto whitespace-pre-wrap p-4 text-sm ${code ? "font-mono" : "font-sans"}`} dir={code ? "ltr" : "auto"}>{raw}</pre>}
        {f.kind === "html" && raw !== null && <div className="max-h-[70dvh] overflow-auto p-4" dir="auto"><SafeHtml html={raw} /></div>}
        {f.kind === "sdocx" && <Sdocx f={f} />}
      </div>
    </section>
  );
}

function Sdocx({ f }: { f: MyFile }) {
  const { t } = useTranslation();
  const urls = useMemo(() => (f.previews ?? []).map((b) => URL.createObjectURL(b)), [f.previews]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  if (!urls.length && !f.text) return (
    <div className="space-y-2 p-4 text-sm">
      <p className="font-medium"><AppIcon n="lock" /> {t("myNotes.sdocxLocked")}</p>
      <p className="text-slate-600">{t("myNotes.sdocxTip")}</p>
    </div>
  );
  return (
    <div className="space-y-3 p-3">
      <p className="rounded-xl bg-amber-50 p-2 text-xs text-amber-900">{t("myNotes.sdocxPartial")}</p>
      {!!urls.length && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{urls.map((u, i) => <img key={u} src={u} alt={t("myNotes.sdocxImage", { n: i + 1 })} className="w-full rounded-lg ring-1 ring-slate-200" loading="lazy" />)}</div>}
      {f.text && <pre className="max-h-[50dvh] overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-sm" dir="auto">{f.text}</pre>}
    </div>
  );
}
