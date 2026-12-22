import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useFocusTrap } from "./useFocusTrap";
import { AppIcon } from "./ui/AppIcons";

/** A dialog above the page: a sheet from the bottom on phones, a centred card on larger screens. */
export function Modal({ title, onClose, wide, children }: { title: ReactNode; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="modal-title" tabIndex={-1}
        className={`max-h-[90dvh] w-full space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl ${wide ? "max-w-2xl" : "max-w-md"}`} style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-start gap-2">
          <h2 id="modal-title" className="min-w-0 flex-1 font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}
