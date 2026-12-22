/**
 * "Something didn't work? / Missing your university?": a small dialog with a way to reach us
 * (Instagram first: most students have it; GitHub for those who do) and a button that copies
 * technical details safe to share. The details are built from an allowlist: app version, browser
 * and system, language, installed or not, institution id and connection method. Never a token,
 * address, name, course or grade.
 */
import { useRef, useState } from "react";
import { grad } from "./ui/palette";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useFocusTrap } from "./useFocusTrap";
import { Button, Textarea } from "./ui";
import { toast } from "./fx";
import { AppIcon } from "./ui/AppIcons";

export const INSTAGRAM_URL = "https://www.instagram.com/havrutaapp/";
export const ISSUES_URL = "https://github.com/havruta-app/havruta-app.github.io/issues/new";

function browserAndOs(ua = navigator.userAgent): string {
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "other";
  const m = /(Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome|Version)\/(\d+)/.exec(ua);
  const name = !m ? "other" : ({ Edg: "Edge", OPR: "Opera", FxiOS: "Firefox", CriOS: "Chrome", Version: "Safari" } as Record<string, string>)[m[1]] ?? m[1];
  const inApp = /WhatsApp|Instagram|FBAN|FBAV|Line\//.test(ua) ? " (in-app)" : "";
  return `${name} ${m?.[2] ?? ""}${inApp} · ${os}`.trim();
}

/** Only these fields, and only safe values (ids are checked against a plain pattern). */
export function debugInfo(o: { institution?: string; method?: string; lang?: string; ua?: string; standalone?: boolean } = {}): string {
  const safe = (v?: string) => (v && /^[a-z0-9-]{1,40}$/i.test(v) ? v : "—");
  return [
    `Havruta ${__APP_VERSION__}`,
    `browser: ${browserAndOs(o.ua)}`,
    `language: ${safe(o.lang)}`,
    `installed app: ${o.standalone ? "yes" : "no"}`,
    `institution: ${safe(o.institution)}`,
    `connection: ${safe(o.method)}`,
  ].join("\n");
}

export function StuckHelp({ institution, method, className = "" }: { institution?: string; method?: string; className?: string }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`text-sm font-medium text-brand-700 underline-offset-2 hover:underline ${className}`}><AppIcon n="help" /> {t("stuck.link")}</button>
      {open && <StuckDialog onClose={() => setOpen(false)} info={debugInfo({ institution, method, lang: i18n.language, standalone: matchMedia?.("(display-mode: standalone)").matches })} />}
    </>
  );
}

/** The contact actions: Instagram, copy non-sensitive details, GitHub. Also used inside the help assistant. */
export function StuckActions({ info }: { info: string }) {
  const { t } = useTranslation();
  const [manual, setManual] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(info); toast(t("common.copied")); } catch { setManual(true); }
  };
  const issue = `${ISSUES_URL}?${new URLSearchParams({ title: t("stuck.issueTitle"), body: `${t("stuck.issueBody")}\n\n\`\`\`\n${info}\n\`\`\`` })}`;
  return (
    <div className="space-y-3">
      <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer"
        className="flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold text-white" style={grad("right", "#c026d3", "#c2410c")}><AppIcon n="camera" /> {t("stuck.instagram")}</a>
      <Button variant="subtle" className="w-full" onClick={() => void copy()}><AppIcon n="copy" /> {t("stuck.copy")}</Button>
      {manual && <Textarea readOnly rows={6} value={info} dir="ltr" autoFocus onFocus={(e) => e.currentTarget.select()} aria-label={t("stuck.copy")} />}
      <p className="text-xs text-slate-500">{t("stuck.safe")}</p>
      <a href={issue} target="_blank" rel="noopener noreferrer" className="block text-center text-sm text-slate-600 underline-offset-2 hover:underline"><AppIcon n="code" /> {t("stuck.github")}</a>
    </div>
  );
}

export function StuckDialog({ info, onClose, title, body }: { info: string; onClose: () => void; title?: string; body?: string }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="stuck-title" tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center gap-2">
          <h2 id="stuck-title" className="flex-1 font-bold">{title ?? <><AppIcon n="help" /> {t("stuck.title")}</>}</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-slate-500 hover:bg-slate-100" aria-label={t("common.close")}><AppIcon n="x" /></button>
        </div>
        <p className="text-sm text-slate-600">{body ?? t("stuck.body")}</p>
        <StuckActions info={info} />
      </div>
    </div>,
    document.body,
  );
}
