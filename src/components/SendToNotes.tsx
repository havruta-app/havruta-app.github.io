import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

/** "Send to Notes" menu: share sheet, formatted copy, PDF / HTML / Markdown. Loads its helpers on first open. */
export function SendToNotes({ title, markdown, className = "" }: { title: string; markdown: string; className?: string }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const r = btn.current?.getBoundingClientRect();
    if (r) {
      const w = 260;
      const left = Math.min(Math.max(8, i18n.dir() === "rtl" ? r.right - w : r.left), innerWidth - w - 8);
      const top = r.bottom + 6 + 300 > innerHeight ? Math.max(8, r.top - 306) : r.bottom + 6;
      setPos({ top, left });
    }
    const close = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    addEventListener("pointerdown", close);
    addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", esc); };
  }, [open, i18n]);

  async function run(kind: "share" | "copy" | "pdf" | "html" | "md") {
    setBusy(true);
    try {
      const m = await import("../notes/sendTo");
      const p = await m.prepare(title, markdown, i18n.dir() as "rtl" | "ltr", i18n.language);
      const base = m.fileBase(title);
      if (kind === "share") { if (!(await m.shareNote(title, p))) { const r = await m.copyRich(p); toast(t(r === "rich" ? "sendNotes.copiedRich" : "sendNotes.copiedPlain")); } }
      else if (kind === "copy") { const r = await m.copyRich(p); toast(t(r === "rich" ? "sendNotes.copiedRich" : "sendNotes.copiedPlain"), 4000); }
      else if (kind === "pdf") { if (!m.printPdf(p)) toast(t("board.popupBlocked")); }
      else if (kind === "html") m.download(`${base}.html`, p.doc, "text/html;charset=utf-8");
      else m.download(`${base}.md`, p.md, "text/markdown;charset=utf-8");
      setOpen(false);
    } catch { toast(t("sendNotes.failed")); }
    finally { setBusy(false); }
  }

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const items: { k: "share" | "copy" | "pdf" | "html" | "md"; icon: string; hint: string }[] = [
    ...(canShare ? [{ k: "share" as const, icon: "phone", hint: "sendNotes.shareHint" }] : []),
    { k: "copy", icon: "copy", hint: "sendNotes.copyHint" },
    { k: "pdf", icon: "file", hint: "sendNotes.pdfHint" },
    { k: "html", icon: "globe", hint: "sendNotes.htmlHint" },
    { k: "md", icon: "clipboard", hint: "sendNotes.mdHint" },
  ];

  return (
    <>
      <button ref={btn} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} disabled={!markdown.trim()}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-brand-700 hover:bg-brand-50 disabled:opacity-40 ${className}`}>
        <AppIcon n="upload" /> {t("sendNotes.button")}
      </button>
      {open && pos && createPortal(
        <div ref={menu} role="menu" aria-label={t("sendNotes.button")} style={{ top: pos.top, left: pos.left }}
          className="fixed z-[80] w-[260px] rounded-2xl bg-white p-1.5 text-sm shadow-xl ring-1 ring-slate-200 animate-[pop_.15s_ease-out]">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-slate-500">{t("sendNotes.apps")}</p>
          {items.map((it) => (
            <button key={it.k} role="menuitem" type="button" disabled={busy} onClick={() => void run(it.k)}
              className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start hover:bg-slate-50 disabled:opacity-50">
              <span aria-hidden className="text-base leading-5"><AppIcon n={it.icon} /></span>
              <span className="min-w-0"><span className="block font-medium">{t(`sendNotes.${it.k}`)}</span><span className="block text-[11px] leading-4 text-slate-500">{t(it.hint)}</span></span>
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}
