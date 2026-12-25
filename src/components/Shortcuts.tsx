import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { GO_KEYS, goTarget, isHelpKey, isTyping, keyLetter } from "../lib/keys";
import { useFocusTrap } from "./useFocusTrap";
import { AppIcon } from "./ui/AppIcons";
import { isEnabled } from "../workspace/workspaceStore";

/** Keyboard shortcuts: "g" then a letter to move between pages, "?" for the list. Off while typing. */
export function Shortcuts() {
  const { t } = useTranslation();
  const [help, setHelp] = useState(false);
  const pending = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, help, () => setHelp(false));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isTyping(e.target)) return;
      if (document.querySelector('[aria-modal="true"]') && !help) return;
      if (isHelpKey(e)) { e.preventDefault(); setHelp((h) => !h); return; }
      const now = Date.now();
      if (pending.current && now - pending.current < 1500) {
        pending.current = 0;
        const to = goTarget(keyLetter(e));
        if (to) { e.preventDefault(); setHelp(false); location.hash = to; }
        return;
      }
      if (keyLetter(e) === "g") pending.current = now;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help]);

  if (!help) return null;
  const rows: [string, string][] = [
    ["Ctrl / ⌘ + K", t("keys.palette")],
    ...Object.keys(GO_KEYS).map((k) => [`g ${k}`, t(`keys.go.${k}`)] as [string, string]),
    ...(isEnabled() ? [
      ["Alt + T", t("workspace.openNew")], ["Alt + W", t("workspace.close")], ["Alt + Shift + T", t("workspace.reopen")], ["Alt + 1–9", t("workspace.goTab")],
      ["Alt + \\", t("workspace.splitToggle")], ["Ctrl / ⌘ + click", t("workspace.linkTab")], ["Alt + click", t("workspace.linkSplit")],
    ] as [string, string][] : []),
    ["?", t("keys.help")],
    ["Esc", t("keys.close")],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && setHelp(false)}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t("keys.title")} className="max-h-[90dvh] w-full max-w-sm overflow-y-auto animate-pop rounded-2xl bg-white p-5 shadow-xl ring-1 ring-slate-200 [animation-duration:.2s]">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">{t("keys.title")}</h2>
          <button className="min-h-9 rounded-lg px-2 text-slate-500 hover:bg-slate-100" onClick={() => setHelp(false)} aria-label={t("keys.close")}><AppIcon n="x" /></button>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([k, label]) => (
              <tr key={k} className="border-t border-slate-100">
                <td className="py-1.5 pe-3"><kbd dir="ltr" className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs">{k}</kbd></td>
                <td className="py-1.5 text-slate-700">{label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
