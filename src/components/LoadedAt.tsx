/** "Loaded at 14:05", beside a button that loads again. */
import { useTranslation } from "react-i18next";

export function LoadedAt({ at }: { at: number }) {
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language === "he" ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(at);
  return <span className="self-center text-xs text-slate-500" data-loaded-at>{t("staffTools.health.loadedAt", { time })}</span>;
}
