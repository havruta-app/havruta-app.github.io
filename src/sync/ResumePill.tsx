/** On the home screen: "continue from the laptop?", when another device was somewhere after this one. */
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { useHold } from "../components/settle";
import { AppIcon } from "../components/ui/AppIcons";
import { elsewhere, seenElsewhere } from "./live";

export default function ResumePill() {
  const { t } = useTranslation(), at = useLiveQuery(() => elsewhere().catch(() => null), []);
  useHold(at === undefined);
  if (!at) return null;
  return (
    <div data-resume className="flex max-w-full items-center gap-1 self-start rounded-xl border border-slate-200 bg-white text-sm shadow-sm">
      <a href={at.route} onClick={() => void seenElsewhere(at.hlc)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 text-slate-700 hover:text-brand-700"><AppIcon n="history" /><span className="min-w-0 truncate">{t("devices.resume.text", { name: at.deviceName })} · <bdi className="font-medium">{at.title}</bdi></span></a>
      <button type="button" onClick={() => void seenElsewhere(at.hlc)} aria-label={t("common.close")} title={t("common.close")} className="grid h-11 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
    </div>
  );
}
