import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { applyUpdate, onUpdateReady, updateReady } from "../pwa/update";
import { AppIcon } from "./ui/AppIcons";

export function UpdateBanner() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(updateReady());
  const [hidden, setHidden] = useState(false);
  useEffect(() => onUpdateReady(() => setReady(true)), []);
  if (!ready || hidden) return null;
  return (
    <div role="status" className="mx-auto mt-2 flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm text-white shadow">
      <span><AppIcon n="sparkles" /> {t("update.ready")}</span>
      <span className="flex gap-2">
        <button className="min-h-9 rounded-lg bg-white px-3 font-semibold text-brand-800" onClick={() => void applyUpdate()}>{t("update.reload")}</button>
        <button className="min-h-9 rounded-lg px-3 text-white underline" onClick={() => setHidden(true)}>{t("update.later")}</button>
      </span>
    </div>
  );
}
