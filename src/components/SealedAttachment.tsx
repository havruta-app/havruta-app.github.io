import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Attachment } from "../db/db";
import { SEALED_LIMIT, directUrls, openSealed, openedBlob, viaExtensionUrl, type Opened } from "../social/sealedFile";
import { browserFamily } from "../moodle/extensionLinks";
import { AppIcon } from "./ui/AppIcons";

const ExtensionGuide = lazy(() => import("./ExtensionGuide").then((m) => ({ default: m.ExtensionGuide })));
/** The first extension version that brings these files. */
const OPENS_SEALED = "0.10.0";

const formatSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** An encrypted group attachment: fetched, checked and decrypted in the browser. */
export function SealedAttachment({ a }: { a: Attachment & { sealed: NonNullable<Attachment["sealed"]> } }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "busy" | "manual" | "done" | "error">("idle");
  const [err, setErr] = useState("");
  const [view, setView] = useState<{ url: string; inline: boolean; name: string; type: string } | null>(null);
  const [needsExt, setNeedsExt] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (view) URL.revokeObjectURL(view.url); }, [view]);

  const show = (o: Opened) => {
    const { blob, inline } = openedBlob(o);
    setView({ url: URL.createObjectURL(blob), inline, name: o.name, type: blob.type });
    setState("done");
  };
  const fail = (e: unknown) => {
    const code = e instanceof Error ? e.message : String(e);
    setErr(code === "TAMPERED" ? t("sealed.tampered") : code === "BAD_KEY" ? t("sealed.badKey") : code);
    setState("error");
  };
  const open = async () => {
    setState("busy"); setErr("");
    let bad: unknown; // a cloud may answer with its own preview page: then try the next way
    const tryOpen = async (bytes: Uint8Array<ArrayBuffer>) => { try { show(await openSealed(bytes, a.sealed)); return true; } catch (e) { bad = e; return false; } };
    for (const u of viaExtensionUrl(a.url) ? [] : directUrls(a.url)) {
      try {
        const res = await fetch(u, { credentials: "omit", referrerPolicy: "no-referrer" });
        if (res.ok && await tryOpen(new Uint8Array(await res.arrayBuffer()))) return;
      } catch { /* this address doesn't let a page read it */ }
    }
    const drive = viaExtensionUrl(a.url);
    if (drive) try {
      const x = await import("../moodle/extension");
      const has = await x.detectExtension(), old = has && x.extensionOutdated(x.extensionVersion(), OPENS_SEALED);
      setNeedsExt(!has || old);
      if (has && !old) {
        // The first time, the extension's own page asks for this one address.
        await x.requestFileAccess(new URL(drive).origin, 3 * 60_000, "cloud");
        if (await tryOpen(new Uint8Array((await x.fetchFileViaExtension(drive, { maxBytes: SEALED_LIMIT + 4096 })).bytes))) return;
      }
    } catch { /* not allowed, or the cloud refused: the manual way below */ }
    if (bad instanceof Error && bad.message !== "TAMPERED") fail(bad); else setState("manual");
  };
  const fromFile = async (f?: File) => {
    if (!f) return;
    try { show(await openSealed(new Uint8Array(await f.arrayBuffer()), a.sealed)); } catch (e) { fail(e); }
  };

  return (
    <div className="space-y-1">
      <button type="button" onClick={open} disabled={state === "busy"} className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-100" title={t("sealed.hint")}>
        <AppIcon n="lock" /> <bdi>{a.name}</bdi>{a.size ? <span dir="ltr">· {formatSize(a.size)}</span> : null} · {state === "busy" ? t("sealed.opening") : t("sealed.open")}
      </button>
      {state === "manual" && (
        <div className="max-w-md rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700">
          <p>{t("sealed.manual")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="act">1. {t("sealed.download")}</a>
            <button type="button" className="act" onClick={() => picker.current?.click()}>2. {t("sealed.pick")}</button>
            <input ref={picker} type="file" accept=".hvenc,application/octet-stream" hidden onChange={(e) => fromFile(e.target.files?.[0])} />
          </div>
          {needsExt && browserFamily() !== "other" && <div className="mt-2 space-y-2">
            <p className="text-slate-500"><AppIcon n="puzzle" /> {t("sealed.newer")}</p>
            <Suspense fallback={null}><ExtensionGuide needs={OPENS_SEALED} /></Suspense>
          </div>}
        </div>
      )}
      {state === "error" && <p className="text-xs text-red-700"><AppIcon n="alert" /> {err}</p>}
      {view && (
        <div className="space-y-1">
          {view.inline && view.type.startsWith("image/") && <img src={view.url} alt={view.name} className="max-h-80 max-w-full rounded border border-slate-200" />}
          <div className="flex gap-3 text-xs">
            {view.inline && view.type === "application/pdf" && <a href={view.url} target="_blank" rel="noopener noreferrer" className="act">{t("sealed.viewPdf")}</a>}
            <a href={view.url} download={view.name} className="act">{t("sealed.save")}</a>
            {!view.inline && <span className="text-slate-500">{t("sealed.noPreview")}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
