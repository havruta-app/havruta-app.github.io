/** How the file is kept, said in a few words, and handing it out. */
import { useTranslation } from "react-i18next";
import { toast } from "../components/fx";
import { Ic } from "./icons";
import type { Session, View } from "./session";

export function SavePill({ s, view, onClash }: { s: Session; view: View; onClash: () => void }) {
  const { t, i18n } = useTranslation(), k = view.save;
  if (k === "clash") return <button type="button" className="ps-pill" data-k="bad" onClick={onClash}><Ic n="alert" /> {t("pdfst.save.clash")}</button>;
  if (k === "error") return <button type="button" className="ps-pill" data-k="bad" onClick={() => void s.flush()}><Ic n="alert" /> {t("pdfst.save.error")}</button>;
  if (k === "ask") return <button type="button" className="ps-pill" data-k="bad" data-testid="ps-save" title={t("pdfst.save.askHelp")} onClick={() => void s.allow()}><Ic n="folder" /> {t("pdfst.save.ask")}</button>;
  if (k === "idle" && !view.savedAt) return null;
  const time = view.savedAt ? new Date(view.savedAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }) : "";
  return <span className="ps-pill" data-k={k} role="status" data-testid="ps-save" title={view.disk ? t("pdfst.save.where", { path: view.disk }) : undefined}><Ic n={k === "saving" || k === "draft" ? "refresh" : "check"} /> {k === "idle" ? t("pdfst.save.savedAt", { time }) : k === "saved" && view.disk ? t("pdfst.save.disk") : t(`pdfst.save.${k}`)}</span>;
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
