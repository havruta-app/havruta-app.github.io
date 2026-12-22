import { useTranslation } from "react-i18next";
import { AppIcon } from "../components/ui/AppIcons";
import { askAi, type AskPlace } from "./open";

/** A quiet way into the assistant from a screen. */
export function AskButton({ place, courseId }: { place: AskPlace; courseId?: string }) {
  const { t } = useTranslation();
  return <button type="button" onClick={() => askAi({ place, courseId })} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"><AppIcon n="sparkles" /> {t("chat.askAi")}</button>;
}
