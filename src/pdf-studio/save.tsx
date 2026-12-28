/** How the file is kept, said in a few words, and handing it out. */
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "../components/fx";
import { db, getKV } from "../db/db";
import { BOOKS_ON, cloudMap } from "../notes/cloudBooks";
import { Ic } from "./icons";
import type { Session, View } from "./session";
import { stampOf } from "./store";

/** This very version of the file is in the student's cloud, by one of the two ways it can get there. */
export function useInCloud(id: string) {
  return !!useLiveQuery(async () => {
    const f = await db.myFiles.get(id); if (!f) return false;
    if (await getKV<boolean>(BOOKS_ON, false)) { const r = (await cloudMap())[id]; if (r && !r.off && !r.clash && r.hash === stampOf(f)) return true; }
    if (!(await getKV<boolean>("settings.syncPdfs", false))) return false;
    for (const k of await db.kv.where("key").startsWith("cloud.pdfs.").toArray()) if ((k.value as Record<string, { mod?: number }> | null)?.[id]?.mod === f.lastModified) return true;
    return false;
  }, [id]);
}

export function SavePill({ s, view, onClash }: { s: Session; view: View; onClash: () => void }) {
  const { t, i18n } = useTranslation(), k = view.save, cloud = useInCloud(s.id);
  if (k === "clash") return <button type="button" className="ps-pill" data-k="bad" onClick={onClash}><Ic n="alert" /> {t("pdfst.save.clash")}</button>;
  if (k === "error") return <button type="button" className="ps-pill" data-k="bad" onClick={() => void s.flush()}><Ic n="alert" /> {t("pdfst.save.error")}</button>;
  if (k === "ask") return <button type="button" className="ps-pill" data-k="bad" data-testid="ps-save" title={t("pdfst.save.askHelp")} onClick={() => void s.allow()}><Ic n="folder" /> {t("pdfst.save.ask")}</button>;
  if (k === "idle" && !view.savedAt) return null;
  const time = view.savedAt ? new Date(view.savedAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }) : "";
  const place = view.disk ? "disk" : cloud ? "cloud" : "here", done = k === "saved" || k === "idle" || (k === "kept" && place === "here"); // kept only here: this is all the saving there is
  return <span className="ps-pill" data-k={done ? "saved" : k} data-place={done ? place : undefined} role="status" data-testid="ps-save" title={[time && t("pdfst.save.savedAt", { time }), view.disk && t("pdfst.save.where", { path: view.disk })].filter(Boolean).join(" · ") || undefined}><Ic n={!done && k !== "kept" ? "refresh" : place === "disk" ? "folder" : place === "cloud" ? "cloud" : "check"} /> {t(`pdfst.save.${done ? place : k}`)}</span>;
}

/** The phone's share window (Files, Drive, WhatsApp, Samsung Notes), or a download on a computer. */
export async function giveBack(s: Session, t: (k: string) => string): Promise<"shared" | "saved" | "cancelled" | "failed"> {
  try {
    const bytes = await s.bytes(), name = /\.pdf$/i.test(s.view.name) ? s.view.name : `${s.view.name}.pdf`, file = new File([bytes as BlobPart], name, { type: "application/pdf" });
    if (canShare(file)) {
      try { await navigator.share({ files: [file], title: name }); return "shared"; }
      catch (e) { if ((e as DOMException).name === "AbortError") return "cancelled"; } // the tap was too long ago or the window failed: an ordinary download
    }
    const { saveBytes } = await import("../moodle/fileDownload"); saveBytes(bytes, name); toast(t("pdfst.downloaded")); return "saved";
  } catch (e) { console.warn("pdf share", (e as Error).message); toast(t("pdfst.saveFailed"), 6000); return "failed"; }
}
export const canShare = (file: File) => { try { return matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file] }); } catch { return false; } };

/** The print window of the browser, for the file with its marks. On a phone the share window has printing in it. */
export async function printPdf(s: Session, t: (k: string) => string) {
  if (matchMedia("(pointer: coarse)").matches) { await giveBack(s, t); return; }
  try {
    const url = URL.createObjectURL(new Blob([(await s.bytes()) as BlobPart], { type: "application/pdf" })), f = document.createElement("iframe"); f.src = url;
    f.style.cssText = "position:fixed;inset:auto;width:0;height:0;border:0"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
    f.onload = () => { try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { window.open(url, "_blank", "noopener"); } }; document.body.append(f); setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 10 * 60_000);
  } catch (e) { console.warn("pdf print", (e as Error).message); toast(t("pdfst.saveFailed"), 6000); }
}
