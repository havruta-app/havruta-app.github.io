/** Choosing which files of the course to take, downloading them into one ZIP, and what could not be fetched. */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Course, type CourseSection } from "../db/db";
import { clientFor, proxyUrl } from "../moodle/sync";
import { isDemo } from "../demo/mode";
import { courseName } from "../courses/prefs";
import { bulkZip, collectFiles, KINDS, moodleLoader, safePart, type BulkFile, type BulkKind, type BulkProgress, type BulkResult } from "../moodle/bulkDownload";
import { browserDownload, withDownload } from "../moodle/fileLinks";
import { extensionSupportsFiles, extensionVersion } from "../moodle/extension";
import { Modal } from "./Modal";
import { Alert, Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const ExtensionGuide = lazy(() => import("./ExtensionGuide").then((m) => ({ default: m.ExtensionGuide })));

const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export default function BulkDownloadModal({ course, sections, only, onClose }: { course: Course; sections: CourseSection[]; only?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const files = useMemo(() => collectFiles(sections), [sections]);
  const groups = useMemo(() => sections.map((s) => ({ id: s.id, name: s.name, n: files.filter((f) => f.sectionId === s.id).length })).filter((g) => g.n), [sections, files]);
  const [kinds, setKinds] = useState<Set<BulkKind>>(new Set(KINDS));
  const [picked, setPicked] = useState<Set<string>>(() => new Set(only ? [only] : groups.map((g) => g.id)));
  const [prog, setProg] = useState<BulkProgress | null>(null);
  const [res, setRes] = useState<BulkResult | null>(null);
  const [err, setErr] = useState("");
  const [single, setSingle] = useState(0);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const chosen = files.filter((f) => picked.has(f.sectionId) && kinds.has(f.kind));
  const known = chosen.reduce((a, f) => a + (f.size ?? 0), 0), unknown = chosen.some((f) => !f.size);
  const mb = (n: number) => new Intl.NumberFormat(i18n.language, { style: "unit", unit: n >= 1e6 ? "megabyte" : "kilobyte", maximumFractionDigits: n >= 1e7 ? 0 : 1 }).format(n >= 1e6 ? n / 1e6 : n / 1e3);
  const flip = <T,>(s: Set<T>, x: T) => { const n = new Set(s); if (!n.delete(x)) n.add(x); return n; };
  const pct = !prog ? 0 : Math.round(Math.min(1, prog.size ? prog.bytes / prog.size : prog.done / prog.total) * 100);
  const busy = !!prog && !res && !err;

  async function client() {
    const acc = await db.accounts.get(course.accountId);
    if (!acc) throw new Error("NO_ACCOUNT");
    return { acc, c: await clientFor(acc) };
  }
  async function start(list: BulkFile[]) {
    const c = new AbortController();
    ctl.current = c;
    setErr(""); setRes(null); setProg({ done: 0, total: list.length, bytes: 0, size: 0, phase: "load" });
    try {
      let load: (f: BulkFile, s: AbortSignal, onBytes: (got: number) => void) => Promise<Uint8Array>;
      if (isDemo()) {
        const { demoPdf } = await import("../demo/pdf");
        load = async (f) => { await wait(120); return f.kind === "pdf" ? new Uint8Array(await demoPdf().arrayBuffer()) : new TextEncoder().encode(`${t("bulk.demoFile")}\n${f.name}\n`); };
      } else {
        const { acc, c: cl } = await client();
        load = acc.authMode ? (await import("../moodle/sessionAdapter")).sessionLoader(cl) : moodleLoader(cl, { siteUrl: acc.siteUrl, proxyUrl: await proxyUrl() });
      }
      const r = await bulkZip(list, courseName(course), { load, signal: c.signal, onProgress: (p) => { if (!c.signal.aborted) setProg(p); } });
      if (r.zip) save(r.zip, `${safePart(courseName(course), 80)}.zip`);
      setRes(r);
    } catch (e) {
      if (c.signal.aborted) setProg(null); else setErr(t((e as Error).name === "AuthExpiredError" ? "bulk.expired" : "bulk.failed"));
    } finally { if (ctl.current === c) ctl.current = null; }
  }
  /** What a page may not read, the browser may still download: one address after the other. */
  async function oneByOne(list: BulkFile[]) {
    const c = new AbortController();
    ctl.current = c;
    try {
      const { c: cl } = await client();
      for (let i = 0; i < list.length && !c.signal.aborted; i++) { setSingle(i + 1); browserDownload(withDownload(cl.fileUrl(list[i].url), true)); await wait(1200); }
    } catch { setErr(t("bulk.failed")); }
    setSingle(0);
  }
  const loose = res?.failed.filter((f) => f.code !== "missing") ?? [];

  return (
    <Modal wide title={<><AppIcon n="download" /> {t("bulk.title")}</>} onClose={onClose}>
      {!prog && !err && (files.length ? <>
        <p className="text-sm text-slate-600">{t("bulk.intro")}</p>
        <div role="group" aria-label={t("bulk.kinds")} className="flex flex-wrap gap-2">
          {KINDS.filter((k) => files.some((f) => f.kind === k)).map((k) => (
            <button key={k} type="button" aria-pressed={kinds.has(k)} onClick={() => setKinds(flip(kinds, k))}
              className={`min-h-9 rounded-full px-3 text-sm font-medium ring-1 transition ${kinds.has(k) ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-slate-500 ring-slate-200"}`}>
              {kinds.has(k) && <AppIcon n="check" />} {t(`bulk.kind.${k}`)} · {files.filter((f) => f.kind === k).length}
            </button>
          ))}
        </div>
        <fieldset className="space-y-1">
          <legend className="flex w-full items-center gap-2 text-sm font-semibold text-slate-800">{t("bulk.sections")}
            <button type="button" className="ms-auto text-xs font-medium text-brand-700 hover:underline" onClick={() => setPicked(picked.size === groups.length ? new Set() : new Set(groups.map((g) => g.id)))}>
              {t(picked.size === groups.length ? "bulk.none" : "bulk.all")}</button>
          </legend>
          <ul className="max-h-60 space-y-0.5 overflow-y-auto">
            {groups.map((g) => (
              <li key={g.id}><label className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-50">
                <input type="checkbox" className="h-4 w-4 shrink-0" checked={picked.has(g.id)} onChange={() => setPicked(flip(picked, g.id))} />
                <bdi className="min-w-0 flex-1 break-words">{g.name}</bdi><span className="shrink-0 text-xs text-slate-500">{t("materials.files", { n: g.n })}</span>
              </label></li>
            ))}
          </ul>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <p className="me-auto text-sm text-slate-600" aria-live="polite">{t("bulk.count", { count: chosen.length })}{known > 0 && <> · {t(unknown ? "bulk.atLeast" : "bulk.about", { size: mb(known) })}</>}</p>
          <Button type="button" disabled={!chosen.length} onClick={() => void start(chosen)}><AppIcon n="download" /> {t("bulk.start")}</Button>
        </div>
      </> : <p className="text-sm text-slate-600">{t("bulk.empty")}</p>)}
      {busy && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-800" role="status">{t("bulk.progress", { done: prog.done, total: prog.total })}{prog.bytes > 0 && <span className="text-slate-500"> · {prog.size > prog.bytes ? t("bulk.of", { got: mb(prog.bytes), size: mb(prog.size) }) : mb(prog.bytes)}</span>}</p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={t("bulk.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>
          {prog.phase !== "load" && <p className="text-sm text-slate-600">{t(`bulk.phase.${prog.phase}`)}</p>}
          <Button type="button" variant="subtle" onClick={() => ctl.current?.abort()}>{t("common.cancel")}</Button>
        </div>
      )}
      {err && <><Alert tone="error">{err}</Alert><Button type="button" variant="subtle" onClick={() => { setErr(""); setProg(null); setRes(null); }}>{t("common.back")}</Button></>}
      {res && !err && (
        <div className="space-y-3">
          {res.added > 0 && <Alert tone="success">{t("bulk.done", { count: res.added, size: mb(res.bytes) })}</Alert>}
          {res.failed.length > 0 && <>
            <p className="text-sm font-semibold text-slate-800">{t("bulk.missed", { count: res.failed.length })}</p>
            <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
              {res.failed.map((x) => <li key={x.file.url} className="rounded-lg bg-slate-50 px-2 py-1"><bdi className="break-all font-medium text-slate-800">{x.file.name}</bdi> <span className="text-xs text-slate-500">{t(`bulk.why.${x.code}`)}</span></li>)}
            </ul>
            {res.failed.some((x) => x.code === "blocked") && !extensionSupportsFiles(extensionVersion()) && <p className="text-xs leading-relaxed text-slate-500">{t("bulk.extHint")}</p>}
            {res.failed.some((x) => x.code === "blocked") && !extensionSupportsFiles(extensionVersion()) && <Suspense fallback={null}><ExtensionGuide needs="0.7.0" /></Suspense>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" onClick={() => void start(res.failed.map((x) => x.file))}><AppIcon n="refresh" /> {t("bulk.retry")}</Button>
              {loose.length > 0 && !isDemo() && <Button type="button" variant="ghost" disabled={single > 0} onClick={() => void oneByOne(loose.map((x) => x.file))}><AppIcon n="download" /> {single ? t("bulk.progress", { done: single, total: loose.length }) : t("bulk.oneByOne")}</Button>}
            </div>
          </>}
          <Button type="button" variant="subtle" onClick={onClose}>{t("common.close")}</Button>
        </div>
      )}
    </Modal>
  );
}
